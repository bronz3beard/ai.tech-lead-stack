# tech-lead-stack

The MCP server for the
[Tech-Lead Stack](https://github.com/bronz3beard/ai.tech-lead-stack): agent
skills and workflows for developers and tech leads, served to any MCP-capable
editor or agent. Optional packs add skills for design, product managers and
recruiting. The skills are bundled; nothing else needs to be cloned.

Requires Node.js 26 or later.

## Set it up

Not a developer?
[Easy setup, no terminal](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/easy-setup.md)
has a one-file download for Claude Desktop and steps for other apps. Everyone
else:

```bash
npx -y tech-lead-stack@latest init
```

It finds the editors on this computer (Claude Code, Claude Desktop, Cursor,
Continue, Cline, Gemini), shows what it will change, and asks once. It adds the
toolbox to each editor; with `--behind-gateway` it leaves the tools to your
gateway instead (below), so no tool is listed twice. It never replaces a
connection you already have; an entry still named `tech-lead-stack` in Claude
Code is renamed `tls`. It also installs:

- Claude Code's `/tls:*` slash commands. The server serves every skill as an MCP
  prompt, and Claude Code lists them after the entry's name, `tls`. Behind a
  gateway that does not pass MCP prompts, `init` adds a second `tls` entry that
  serves only these commands (`TLS_SERVE=prompts`), so the gateway keeps serving
  every tool. A command you pick this way is recorded as started by you;
- Cursor skills and Continue prompts;
- the workflow files, into the project you run it from (Antigravity and Gemini
  read them there);
- RTK, which cuts the tokens your assistant spends reading command output. It is
  a checked download of a tested version, turned on for Claude Code;
- the read guard, a hook in Claude Code, Cursor, Gemini, Codex and Antigravity.
  An agent gets a skill only from this server, with the `get_skills` tool. The
  guard refuses a read or search of skill files on disk, a fetch of the
  toolbox's GitHub sources, and `npm`/`pnpm`/`yarn`/`bun` `pack`, `view`,
  `show`, `info`, `install`, `i` or `add` of the toolbox package or repository;
  `npx`, `bunx` and `pnpm dlx` are allowed. It tells the agent to use
  `get_skills`. Tested in this repository's scripts; not yet confirmed in a real
  session on any editor. Cursor's hook covers `Read` and shell commands, and
  Codex's covers shell commands only.

Everyone gets the Developer pack. `--design`, `--pm` and `--hr` add the design,
product manager and recruiting packs. On a computer that is already set up,
`init --pm` (for example) adds that pack and asks nothing else.

Then it creates your settings file and, if you like, asks for your metrics
server's address and an agent token (for usage metrics) and API keys. Tokens and
keys are not shown as you type.

`--dry-run` only shows the plan. `--yes` accepts the recommended choices without
questions, for AI assistants and scripts. `--no-rtk` and `--no-project` skip
those parts. Later runs keep `--no-rtk`, `--ide` and `--behind-gateway`;
`--rtk`, `--ide auto` and `--no-behind-gateway` undo them. `--usage-log` turns
on the local usage log (below). Restart your editors afterwards. The copied
files then stay current by themselves: each time the server starts on a new
release, it updates them (new commands appear from the next session). Any you
edited are left alone; `TLS_AUTO_REFRESH=0` turns this off.

To remove it all: `npx -y tech-lead-stack@latest uninstall` shows what it would
remove, and `--apply` removes it, the read guard included. Your settings file
and RTK are kept.

The toolbox keeps your settings file and install record in the folder
`~/.tech-lead-stack`. If a file has that name, `init` and `uninstall` stop and
say so, and `doctor` reports it: move or rename that file, then run the command
again.

## Connect it by hand

### Claude Code

```bash
claude mcp add tls -- npx -y tech-lead-stack
```

The name `tls` makes the slash commands `/tls:<skill>`.

### Cursor, Continue, Cline, Antigravity and other MCP clients

Add this to the client's MCP server configuration:

```json
{
  "mcpServers": {
    "tls": {
      "command": "npx",
      "args": ["-y", "tech-lead-stack"]
    }
  }
}
```

Then ask your agent to list the available skills.

### Behind a gateway

If your editor already talks to a gateway, let the gateway start this server
instead of registering it a second time. Print the entry to give it, and add it
to your gateway the way its own guide says:

```bash
npx -y tech-lead-stack@latest mcp-entry
```

Then run `npx -y tech-lead-stack@latest init --behind-gateway`. It writes no
tools entry and never edits the gateway; if your gateway does not pass MCP
prompts, it adds a `tls` entry that serves only the slash commands
(`TLS_SERVE=prompts`). The tools appear under the gateway's name, such as
`mcp__my-gate__list_skills`. See
[Use the toolbox behind a gateway](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/mcp-proxy-setup.md#without-a-clone-start-the-stack-with-npx).

## Check your setup

```bash
npx -y tech-lead-stack@latest doctor
```

It checks Node.js, your settings file, which features your keys turn on, whether
your metrics server accepts your agent token for usage metrics (a check that
records nothing), and how each editor on this computer reaches the toolbox, then
says what to do about anything missing. It changes no setting and no editor; it
only copies knowledge items from Antigravity's old folders into your knowledge
items folder (below). Add `--json` to get the same report for an AI assistant.

## Settings and API keys

Put settings in one file, `~/.tech-lead-stack/.env`, and every editor uses them.
A value in an editor's MCP `env` block wins over the file, for that editor only.
The server never reads the `.env` of the project you have open; that file
belongs to your app.

Tools that call models themselves, such as the reflexion loops, need the
matching API keys (for example `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`).

Knowledge items, the notes agents save with `create_knowledge_item` and read in
later sessions, live in one folder for every project: `KI_HOME`, default
`~/.knowledge-items`. They are optional; with none, everything works. Before an
agent marks one as approved, your editor asks you. See
[Configuration](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/configuration.md).

## Usage metrics

The simplest is the local usage log. Set `TLS_USAGE_LOG="1"` in your settings
file (or run `init --usage-log`): each skill you use adds one line to
`~/.tech-lead-stack/usage.jsonl`, and nothing leaves your computer.
`npx -y tech-lead-stack@latest usage` sums it up; add `--days 7` for the last
week.

To send usage to a metrics server you run or were given, add its address and an
agent token from it to `~/.tech-lead-stack/.env`. The package does not include a
metrics server;
[what one must accept](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/usage-metrics.md#level-2-a-metrics-server):

```bash
TECH_LEAD_STACK_URL="https://<your metrics server>"   # http only for localhost
TECH_LEAD_API_KEY="tls_..."
```

Each skill you use is then sent to it, and so are `plan_pipeline`,
`record_inquiry_outcome` and each step of a `reflexion_loop` run. Without both
settings, nothing is sent and everything else works.

## Other commands

- `repo`: prints your project's repository (`owner/name`), the one skills file
  issues on: `TLS_REPO` in the project's `.env`, then in your settings file,
  then the project's git `origin`.
- `mcp-entry`: prints the server entry to give a gateway.
- `continuity`: handover and resume records, kept in your own private handover
  repository (`TLS_HANDOVER_STORE`).
- `tool <name>`: runs a script that a skill needs.

`npx -y tech-lead-stack@latest help` lists them all.

## Verify the package

Every version since 1.0.3 is built by GitHub Actions and has npm provenance:

```bash
npm audit signatures
```

## Help, bugs and security

- Questions and bugs:
  [SUPPORT.md](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/SUPPORT.md)
- Vulnerabilities (report privately):
  [SECURITY.md](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/SECURITY.md)

## Licence

[MIT](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/LICENSE)
