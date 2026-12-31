# Usage metrics

[← Back to the README](../README.md)

The toolbox can count which skills you use, at three levels. Each level is off
until you turn it on, and each is its own choice: turning one on never turns on
another.

A skill's use is counted only when it loads through the toolbox's MCP server:
when you pick a command (the editor asks the server for that prompt) or when an
agent calls the `get_skills` tool.

## With the Claude Desktop extension

Nothing is collected unless you allow it on the extension's settings screen:

- **Keep a list of the skills I use** turns on level 1.
- **Usage server address** and **Usage server token** turn on level 2. Your team
  gives you both. Leave them empty and nothing is sent.

## Level 1: the local usage log

One line per skill use, kept in a file on your computer. Nothing is sent
anywhere, and no account, address or token is needed.

Turn it on with `tech-lead-stack init --usage-log`, by answering `1` when init
asks, or by putting `TLS_USAGE_LOG="1"` in `~/.tech-lead-stack/.env`.

Each line holds the skill's name, the time, how it was started (`prompts/get`
for a command you picked, `tools/call` for an agent's `get_skills` call),
whether it loaded, how long that took, and your editor's name. With
`TLS_USAGE_LOG_PROJECT="1"` it also holds the project's name.

The log is `~/.tech-lead-stack/usage.jsonl`, or the file `TLS_USAGE_LOG_FILE`
names. Over 5 MB it moves to `usage.1.jsonl` (replacing an older one) and a new
log starts. Two MCP servers moving it at the same moment can drop the older
history.

See what it holds with:

```bash
tech-lead-stack usage            # all time
tech-lead-stack usage --days 30  # the last 30 days
```

It prints the number of skill uses (loaded, and asked for but not found), the
most-used skills, and the skills you have never used. It reads both log files.

To turn it off, remove the `TLS_USAGE_LOG` line or set it to anything but `1`.
Delete the log files whenever you like. Settings:
[Local usage log](configuration.md#local-usage-log).

## Level 2: a metrics server

The MCP server can send each skill use, `plan_pipeline` call,
`record_inquiry_outcome` call and reflexion step (`reflexion_loop` and
`reflexion_resume`) to a metrics server: any server that accepts the calls
below. The toolbox does not include one and has no built-in address. Without
both of these settings it sends nothing:

- `TECH_LEAD_STACK_URL`: the server's address, `https://`, or `http://` for
  localhost only.
- `TECH_LEAD_API_KEY`: an agent token from that server that may send usage
  events. It starts with `tls_`. Never put it in a prompt, a log or a commit.

Put both in `~/.tech-lead-stack/.env`, or your clone's `.env`.
`npx -y tech-lead-stack@latest doctor` then says whether the server accepts the
token, when it last stored an event from this computer, and how many events are
waiting. It records nothing itself. Tokens can expire: when one does, `doctor`
says so, and events wait on your computer until you put a new one in.

### When the server cannot be reached

Each event is saved to a small file before it is sent, and the file is removed
once the server has the event. So an outage, an expired token or an editor you
close does not lose it, and a slow server never holds up a skill. Waiting events
go out after the next event that arrives, up to 20 a minute.

The files are in `~/.tech-lead-stack/events/<server>/`, readable by you only,
and hold what is listed below and nothing more. At most 5,000 wait; the oldest
go first. Delete the folder whenever you like: you lose only events not sent
yet.

### What is sent

One `POST /api/events` per event, with the token as
`Authorization: Bearer <token>` and a JSON body. The exact fields are in
[`packages/core/src/lib/ingest-event.ts`](../packages/core/src/lib/ingest-event.ts):

| Field                                             | What it holds                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eventId`                                         | A new UUID per event. A retry sends the same one, so the event can be stored once.                                                                                                                                                                                                                                        |
| `mcpMethod`                                       | `prompts/get` or `tools/call`: see [Who started the work](#who-started-the-work).                                                                                                                                                                                                                                         |
| `claimedUser`                                     | `true` when a launcher file said a person started it. Nothing can check that.                                                                                                                                                                                                                                             |
| `skillName`, `kind`                               | What ran, and the [kind of event](methodology.md#analytics).                                                                                                                                                                                                                                                              |
| `projectName`, `gitBranch`, `prNumber`            | The project: the name the agent gives, else the one in `package.json`, else the git repository's folder name (outside git, the folder's own name); the branch of the one folder your editor names; the pull request number, in CI only.                                                                                   |
| `model`, `agent`                                  | The model and agent, as the agent names them. A reflexion step sends the run's model and no agent; `plan_pipeline` sends neither.                                                                                                                                                                                         |
| `duration`, `status`, `error`                     | Seconds taken, `SUCCESS` or `ERROR`, and the error message.                                                                                                                                                                                                                                                               |
| Token counts                                      | `promptTokens` and the like. For a skill, the estimated size of its text; for a reflexion step, the model's usage.                                                                                                                                                                                                        |
| `usageFromProvider`                               | On reflexion steps: `true` when the token counts come from the model provider.                                                                                                                                                                                                                                            |
| `sessionId`, `loopRunId`, `loopPhase`, `teamRole` | Which session, reflexion run, phase and dev-team role the event belongs to.                                                                                                                                                                                                                                               |
| `autonomy`                                        | `DIRECTED` or `AUTONOMOUS`.                                                                                                                                                                                                                                                                                               |
| `metadata`                                        | Your git user name, your editor's name and version, the skill's cost note and `source` (always `mcp`), none of them on reflexion steps; and a step's own details. For `record_inquiry_outcome`: how the session ended and its counts, never the conversation. An event sent late also has `occurredAt`: when it happened. |

A text that is too long is cut, and an optional value that does not fit is left
out, so one odd value never costs the whole event.

It never sends your prompts, the skill's text, file contents or API keys. The
body does not say whose event it is: the server takes that from the token.

Reflexion steps carry no branch and no pull request number, and their `duration`
is 0. For every other event the branch is read fresh, from the one folder your
editor names. It stays empty with several folders open, when that folder is not
a git repository, and when the editor names no folder (some editors, and
gateways that do not pass folders on). It is never read from the folder the
server was started in, which may be another project.

### What the server answers

| Answer                          | What it means                                                | What the toolbox does                                |
| ------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------- |
| Any `2xx`                       | Stored, or already stored.                                   | Nothing more.                                        |
| `400`                           | The body does not fit what the server accepts.               | Says so on stderr and drops the event.               |
| `401`                           | The token is unknown, expired or revoked.                    | Says so on stderr and keeps the event to send later. |
| `403`                           | The token may not send usage events.                         | The same.                                            |
| `429`                           | Too many calls for this token.                               | The same.                                            |
| Any other answer, such as `404` | Not an answer the toolbox knows; the address may be wrong.   | Says so on stderr and keeps the event to send later. |
| `5xx`, no answer                | The server had a problem, or took longer than three seconds. | Tries twice more, same `eventId`, then the same.     |

`GET /api/events` with the token is how `doctor` checks it: `204` means events
are accepted, and nothing is stored. A failed event never stops your work.

### Who started the work

The MCP request behind an event says who started it:

| `mcpMethod`   | What it means                                                                                           | Started by |
| ------------- | ------------------------------------------------------------------------------------------------------- | ---------- |
| `prompts/get` | You picked the slash command. MCP prompts are user-controlled: the editor sends this, the model cannot. | You        |
| `tools/call`  | The model called a tool, and a launcher file said a person started it (`claimedUser`).                  | Unverified |
| `tools/call`  | The model called a tool on its own.                                                                     | The agent  |

A prompt hands the agent the skill and says it is already loaded, so the agent
does not normally load it again. Which editors send `prompts/get`:

| Editor                | Your slash commands                                                                                   | Started by              |
| --------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------- |
| Claude Code           | MCP prompts, `/tls:<skill> (MCP)`, once it reaches the server by the name `tls` (`init` sets this up) | You                     |
| Gemini CLI, VS Code   | They list MCP prompts too, but this is not tested here                                                | You, if they do         |
| Cursor                | Prompts are not in its slash menu; the skills are files in `~/.cursor/skills`                         | Unverified or the agent |
| Continue, Antigravity | Launcher files that ask the agent to call `get_skills`                                                | Unverified or the agent |
| Codex CLI             | No MCP prompt support yet ([openai/codex#8342](https://github.com/openai/codex/issues/8342))          | Unverified or the agent |

Behind a gateway that forwards only tools, `init` adds a second entry named
`tls` that serves only the prompts, so your slash commands are still counted as
yours.

```mermaid
sequenceDiagram
  actor You
  participant Editor as Editor (Claude Code)
  participant Gate as Gateway (optional)
  participant TLS as tls MCP server
  participant Metrics as Metrics server /api/events

  You->>Editor: pick /tls:plan
  Editor->>TLS: prompts/get "plan" (to the prompts-only tls entry when a gateway is used)
  TLS->>Metrics: event, mcpMethod prompts/get
  Note over Metrics: started by you
  TLS-->>Editor: the skill
  Editor->>Gate: tools/call get_skills (another skill the agent chose)
  Gate->>TLS: tools/call get_skills
  TLS->>Metrics: event, mcpMethod tools/call
  Note over Metrics: started by the agent
```

## Level 3: sharing counts with the maintainer

Planned, not built. It will be off by default, and when you turn it on it will
send weekly counts only, taken from your local log (level 1). Until then nothing
is shared with the maintainer.

## What the local log never holds

The skill's text, your prompts, tool arguments, file contents, API keys and
tokens. The toolbox writes the log and reads it for `tech-lead-stack usage`;
nothing else is done with it.
