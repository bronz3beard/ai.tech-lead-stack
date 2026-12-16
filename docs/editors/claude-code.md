# Claude Code Setup

[← Back to the README](../../README.md)

Claude Code (the VS Code extension, desktop app, and CLI) is supported natively.
The MCP server serves every skill as an MCP prompt, so Claude Code lists each
one as a slash command: `/tls:<skill> (MCP)`. That needs the server registered
under the name `tls`, which `npx -y tech-lead-stack@latest init` does (see
[Slash commands from the server](#slash-commands-from-the-server-mcp-prompts)).
The clone installer (`install.sh`) still registers the server as
`tech-lead-stack` and generates one command file per skill instead.

## What gets installed, and where

Outside your project, this integration writes only to your home directory, not
to your app repository: the two locations below, plus its install record
`~/.tech-lead-stack/installed.json` (see below).

| Path                      | What it holds                                                                                                                                                 | Safe to delete?                                              |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------- |
| `~/.claude/commands/tls/` | One generated `.md` file per skill, kept current automatically (see below). Not written when Claude Code reaches the server as `tls`; `init` then removes it. | Yes. Re-run the installer to restore.                        |
| `~/.claude.json`          | Your Claude Code config. The installer adds one key under `mcpServers` and touches nothing else.                                                              | **No.** This file also holds your account and session state. |

### Keeping `/tls:` current

The installer records what it wrote in `~/.tech-lead-stack/installed.json`. Each
time the MCP server starts (every Claude Code session, also behind a gateway
such as slm-gate), it brings those commands up to its own release: new skills
are added, changed ones updated, removed ones deleted. A clone install refreshes
from the checkout, so a `git pull` is enough; an npm install refreshes when npx
fetches a new release. New commands show up from the **next** session.

- A command you edited is never overwritten by the automatic refresh; re-running
  the installer replaces it and saves your copy in `~/.tech-lead-stack/backup/`.
- Turn the refresh off with `TLS_AUTO_REFRESH=0` in the server's environment.
- `npx tech-lead-stack doctor` shows the last refresh and anything it left
  alone.

### Slash commands from the server (MCP prompts)

The MCP server serves every editor-ready skill (`ideEligible` in
`.ai/agent-surfaces.json`) as an MCP prompt with one optional `context`
argument. Claude Code lists a server's prompts as `/<server name>:<prompt>`, so
with the server registered as `tls` you get `/tls:plan (MCP)`, `/tls:ask (MCP)`
and so on. Typing `/mcp__tls__plan` also runs it.

A prompt is controlled by the user: Claude Code fetches it only when you pick
it, and the model cannot. So a skill started this way is recorded as started by
you (`invokedBy: user`). A skill the agent loads with `get_skills` is recorded
as started by an agent, and a command file's claim that you started it is
recorded as `unverified` (see "Who started the work" in
[docs/web-app.md](../web-app.md)). The prompt hands the agent the launcher's
steps and the skill itself, and tells it skill acquisition (Phase 0) is already
done.

`init` sets this up:

- A direct entry still named `tech-lead-stack` is renamed `tls`, with its
  settings kept.
- Behind a gateway such as slm-gate, which serves only tools and under its own
  name, `init` adds a second entry named `tls` that serves only the prompts
  (`TLS_SERVE=prompts`). It starts the same toolbox the gateway starts and lists
  no tools, so the gateway keeps serving every tool exactly as before. See
  [docs/mcp-proxy-setup.md](../mcp-proxy-setup.md#slash-commands-beside-a-gateway).
- Once Claude Code reaches the server as `tls`, `init` writes no
  `~/.claude/commands/tls/` files and removes the ones an earlier install wrote,
  so no command is listed twice. If `tls` cannot be used (a gateway reached by
  URL, or another server already named `tls`), the command files stay.

> [!IMPORTANT] `~/.claude.json` is a live file that Claude Code rewrites while
> it runs. The installer prefers the `claude` CLI
> (`claude mcp add-json ... --scope user`) and only edits the file directly when
> that CLI is unavailable. In the fallback path it writes a backup to
> `~/.claude.json.bak` first and replaces the file atomically. Nothing inside
> your project is modified either way.

## Step 1: Clone the Repository

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git tech-lead-stack
cd tech-lead-stack
```

## Step 2: Run the Installer with the Claude Code Flag

```bash
./install.sh --link . --ide claude-code
```

**Already linked this project with a previous `install.sh` run?** You do not
need to re-link anything. The Claude Code surface is entirely global, so one run
from any directory enables it for every project you have linked, past and
future. Use `--ide-only` to skip project linking, dependency installs, and the
GitHub CLI auth check:

```bash
./install.sh --link . --ide claude-code --ide-only
```

## Step 3: Verify

```bash
# The MCP server is registered at user scope
jq '.mcpServers["tech-lead-stack"]' ~/.claude.json

# The slash commands were generated
ls ~/.claude/commands/tls/ | head

# The generated commands name the tool your client actually exposes
grep -rho "mcp__[a-z0-9-]*__" ~/.claude/commands/tls/ | sort | uniq -c
```

The last check should print exactly one name. On a direct install it is
`mcp__tech-lead-stack__`. If you run the stack behind a proxy it is the
**proxy's** name (`mcp__slm-gate__`, or whatever yours is registered as), and
the first check above finds nothing under `tech-lead-stack` — that is correct,
not a failure. See
[Running the stack behind an upstream MCP proxy](../mcp-proxy-setup.md).

To get verified slash commands after `install.sh`, run
`npx -y tech-lead-stack@latest init`: it renames the `tech-lead-stack` entry to
`tls` (or adds a prompts-only `tls` entry beside your gateway) and removes the
command files. Then `jq '.mcpServers.tls' ~/.claude.json` shows the entry.

## Step 4: Use It

Reload Claude Code, then type `/tls:` in the chat. The picker lists every skill,
for example `/tls:ask`, `/tls:plan`, or `/tls:vertical-slice` (marked `(MCP)`
when they come from the server as prompts). Each command carries its workflow's
full instructions, so every downstream gate behaves exactly as it does in other
clients; a prompt also carries the skill, so Phase 0 is already done. Anything
you type after the command name is passed through as extra context.

```text
/tls:vertical-slice decompose the checkout refactor into slices
```

## Options

| Flag                | Default           | Why you would change it                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :------------------ | :---------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ide-only`        | off               | Configure the IDE surface and stop. No project files are written, no dependencies installed, no `gh auth` wait.                                                                                                                                                                                                                                                                                                                                                                  |
| `--mcp-name <name>` | `tech-lead-stack` | Register the MCP server under a different name, **and** force that name into the generated commands as `mcp__<name>__<tool>`. You rarely need this: when a proxy is already registered and reaches this checkout, the installer detects it and names it automatically. Pass this to override the detection, or to add a second deliberately-named server. `MCP_SERVER_NAME=<name>` in the environment does the same thing. See [docs/mcp-proxy-setup.md](../mcp-proxy-setup.md). |
| `--domains <list>`  | `eng,pm,hr`       | Restrict generated commands to certain skill domains. `--domains eng` gives you engineering skills only.                                                                                                                                                                                                                                                                                                                                                                         |

## Which skills become commands

A skill is offered to Claude Code when **either** of these is true:

1. A workflow launcher exists for it in `.agents/workflows/`,
   `.agents/pm-workflows/`, or `.agents/hr-workflows/`.
2. It is `surface: public` **and** its `modes` include `mcp`.

This is the same agent-agnostic rule every installer adapter uses, read from
`.ai/agent-surfaces.json`. It means `surface: internal` skills stay out of your
command picker unless a workflow deliberately exposes them, and skills that
never declared themselves MCP-callable are never offered through an MCP-backed
command. See [Skill Readiness](../skill-readiness.md) for how the gating fields
work.

## Uninstalling

```bash
rm -rf ~/.claude/commands/tls
claude mcp remove tls --scope user              # after init
claude mcp remove tech-lead-stack --scope user  # an install.sh entry
```

`npx -y tech-lead-stack@latest uninstall --apply` removes every entry that
starts the toolbox, whatever its name, including a prompts-only `tls` entry.
