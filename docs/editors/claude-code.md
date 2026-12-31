# Claude Code Setup

[← Back to the README](../../README.md)

Claude Code (the VS Code extension, desktop app, and CLI) is supported natively.
The MCP server serves every skill as an MCP prompt, so Claude Code lists each
one as a slash command: `/tls:<skill> (MCP)`. That needs the server registered
under the name `tls`, which `init` does (see
[Slash commands from the server](#slash-commands-from-the-server-mcp-prompts)).
The clone installer ([`install.sh`](../../install.sh)) runs `init` from its
checkout for Claude Code, so both give the same setup. Only
`install.sh --mcp-name <name>` generates one command file per skill instead.

If the `tls` plugin from your claude.ai account (the Claude Desktop `/` menu)
appears in Claude Code, switch it off there: `init` already gives the same
commands.

## What gets installed, and where

Outside your project, this integration writes only to your home directory, not
to your app repository: the two locations below, the read guard in
`~/.claude/settings.json` and `~/.tech-lead-stack/hooks/`
([below](#the-read-guard)), plus its install record
`~/.tech-lead-stack/installed.json` (see below).

| Path                      | What it holds                                                                                                                                                                       | Safe to delete?                                              |
| :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| `~/.claude/commands/tls/` | One generated `.md` file per skill, kept current automatically (see below). Not written when Claude Code reaches the server as `tls`; `init` then removes it.                       | Yes. Re-run the installer to restore.                        |
| `~/.claude.json`          | Your Claude Code config. The installer adds the `tls` key under `mcpServers`, and never edits a gateway's entry, not even that gateway's `DOWNSTREAM_MCP`. Nothing else is touched. | **No.** This file also holds your account and session state. |

### Keeping `/tls:` current

The installer records what it wrote in `~/.tech-lead-stack/installed.json`. Each
time the MCP server starts (every Claude Code session, also behind a gateway),
it brings those commands up to its own release: new skills are added, changed
ones updated, removed ones deleted. A clone install refreshes from the checkout,
so a `git pull` is enough; an npm install refreshes when npx fetches a new
release. New commands show up from the **next** session.

- A command you edited is never overwritten by the automatic refresh; re-running
  the installer replaces it and saves your copy in `~/.tech-lead-stack/backup/`.
- Turn the refresh off with `TLS_AUTO_REFRESH=0` in the server's environment.
- `npx tech-lead-stack doctor` shows the last refresh and anything it left
  alone.

### The read guard

A skill is meant to reach an agent through the MCP server (`get_skills`, or a
`/tls:` command), never by reading its file. `init` therefore also adds two
things to Claude Code's `settings.json`, after showing them and asking:

- one `PreToolUse` hook for `Read`, `Grep`, `Glob`, `Bash` and `WebFetch`. It
  runs `~/.tech-lead-stack/hooks/read-guard.mjs`. It refuses two things. (1)
  Reading or searching the installed toolbox's skill files or `skills.pack` on
  disk. (2) Fetching the toolbox: a `WebFetch` or `curl` of its GitHub or npm
  sources, `git clone`, or `npm`/`pnpm`/`yarn`/`bun` `pack`, `view`, `show`,
  `info`, `install`, `i` or `add` of the `tech-lead-stack` package. `npx`,
  `bunx` and `pnpm dlx` stay allowed, so `npx -y tech-lead-stack@latest init`
  works. It allows everything else, and allows everything inside a toolbox
  checkout (a `package.json` named `tech-lead-stack-workspace` beside
  `.ai/skills` and `.agents/workflows`). Tested in this repository's scripts;
  not yet confirmed in a real session on any editor. Cursor's hook covers `Read`
  and shell commands, and Codex's covers shell commands only;
- two `Read` deny rules that name the skill pack (`skills.pack`) only. Nothing
  names a clone of this repository, so you can still read and edit the skills
  there.

The file as it was is kept beside it as `settings.json.bak`, and `init` prints
that path (also with `--yes`). `uninstall --apply` takes out exactly these
entries and deletes the script. A deny rule for the pack that you had written
yourself before `init` is noted as yours and stays. `doctor` says when the
script is missing or out of date, or when the `node` it was set up with is gone;
running `init` again fixes each.

**More than one profile.** Claude Code keeps its settings in the folder
`CLAUDE_CONFIG_DIR` names, or in `~/.claude` when that is not set. `init` edits
one folder per run, so run it once per profile, with `CLAUDE_CONFIG_DIR` set to
that profile's folder each time. The same goes for `uninstall`. A profile's MCP
servers are in `.claude.json` inside that folder (the default profile's file is
`~/.claude.json`), so the `tls` server is added per profile too. The guard's own
folder, `~/.tech-lead-stack/hooks/`, is shared by every profile: `uninstall`
keeps it while any profile's settings file still runs it, and says which.

**`@file` mentions.** A file you attach yourself by typing `@` and its path is
not a tool call, so the hook does not see it. If you want that path closed too,
start Claude Code with `CLAUDE_CODE_DISABLE_FILE_MENTIONS=1`. It turns off `@`
mentions for every file, which is why it is your choice and not set for you.

### Slash commands from the server (MCP prompts)

The MCP server serves every editor-ready skill (`ideEligible` in
`.ai/agent-surfaces.json`) as an MCP prompt with one optional `context`
argument. Claude Code lists a server's prompts as `/<server name>:<prompt>`, so
with the server registered as `tls` you get `/tls:plan (MCP)`, `/tls:ask (MCP)`
and so on. Typing `/mcp__tls__plan` also runs it.

A prompt is controlled by the user: Claude Code fetches it only when you pick
it, and the model cannot. So a skill started this way is recorded as started by
you. A skill the agent loads with `get_skills` is recorded as started by an
agent, and a command file's claim that you started it is recorded as unverified
(see [Who started the work](../usage-metrics.md#who-started-the-work)). The
prompt hands the agent the skill itself (the command's launcher only says to
load it, so it is left out), and tells it skill acquisition (Phase 0) is already
done.

`init` sets this up:

- A direct entry still named `tech-lead-stack` is renamed `tls`, with its
  settings kept.
- Run from a clone (`node <clone>/packages/core/dist/mcp-server.mjs init`, or
  [`install.sh`](../../install.sh)), it registers that clone and moves its own
  entries that start the toolbox from npm onto it, keeping their other settings;
  a gateway's entry is left as it is. Run with `npx`, it registers the npm
  package and never replaces a clone.
- Behind a gateway that serves only tools, under its own name, `init` (with
  `--behind-gateway`, or when the gateway already starts the toolbox) adds a
  second entry named `tls` that serves only the prompts (`TLS_SERVE=prompts`).
  It starts the same toolbox the gateway starts and lists no tools, so the
  gateway keeps serving every tool exactly as before. See
  [docs/mcp-proxy-setup.md](../mcp-proxy-setup.md#slash-commands-beside-a-gateway).
- Once Claude Code reaches the server as `tls`, `init` writes no
  `~/.claude/commands/tls/` files and removes the ones an earlier install wrote,
  so no command is listed twice. If `tls` cannot be used (a gateway reached by
  URL, or another server already named `tls`), the command files stay.
- Profiles can share those command files, by linking their `commands` folder (or
  `commands/tls`) to the one in `~/.claude`. The files then stay until every
  such profile has the `tls` server, and `init` prints which profile to run it
  for next. It looks at `~/.claude`, at folders beside it whose name starts with
  `.claude`, and at every profile whose read guard `init` set up. `uninstall`
  does not wait: it removes the shared files for every profile.

> [!IMPORTANT] `~/.claude.json` is a live file that Claude Code rewrites while
> it runs. The installer prefers the `claude` CLI
> (`claude mcp add-json ... --scope user`) and only edits the file directly when
> that CLI is unavailable. In the fallback path it writes a backup to
> `~/.claude.json.bak` first and replaces the file atomically, keeping its
> permissions (it can hold keys, so a private file stays private). Nothing
> inside your project is modified either way.

## Step 1: Clone the Repository

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
```

## Step 2: Run the Installer with the Claude Code Flag

From your project's folder:

```bash
~/tech-lead-stack/install.sh --link . --ide claude-code
```

**Already linked this project with a previous [`install.sh`](../../install.sh)
run?** You do not need to re-link anything. The Claude Code surface is entirely
global, so one run from any directory enables it for every project you have
linked, past and future. Use `--ide-only` to skip project linking, dependency
installs, and the GitHub CLI auth check:

```bash
~/tech-lead-stack/install.sh --link . --ide claude-code --ide-only
```

## Step 3: Verify

```bash
# The server is registered at user scope as "tls", started from this clone
jq '.mcpServers.tls' ~/.claude.json

# Behind a gateway, "tls" serves only the slash commands
#   "env": { "TLS_SERVE": "prompts" }

# One line per editor, with what serves the slash commands
node ~/tech-lead-stack/packages/core/dist/mcp-server.mjs doctor
```

No `~/.claude/commands/tls/` folder is expected: the slash commands are the
server's prompts. With `--mcp-name <name>`, the command files are there instead,
and every one should name the server your client lists:

```bash
grep -rho "mcp__[a-z0-9-]*__" ~/.claude/commands/tls/ | sort | uniq -c
```

See [Use the toolbox behind a gateway](../mcp-proxy-setup.md).

## Step 4: Use It

Reload Claude Code, then type `/tls:` in the chat. The picker lists every skill,
for example `/tls:ask`, `/tls:plan`, or `/tls:vertical-slice` (marked `(MCP)`
when they come from the server as prompts). Each one is described by its
category and a one-line summary, for example
`Planning · A full, step-by-step implementation plan` (the skill's `category:`
and `summary:`). Each command is a short stub that loads the skill with
`get_skills`, so every gate is the skill's own, as in other clients; a prompt
carries the skill itself, so Phase 0 is already done. Anything you type after
the command name is passed through as extra context.

```text
/tls:vertical-slice decompose the checkout refactor into slices
```

## Options

| Flag                       | Default | Why you would change it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------- | :------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ide-only`               | off     | Configure the IDE surface and stop. No project files are written, no dependencies installed, no `gh auth` wait.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--mcp-name <name>`        | `tls`   | Instead of running `init`, register the MCP server under this name and generate command files that call `mcp__<name>__<tool>`. You rarely need this: `init` finds a gateway itself. Use it for a second, deliberately named server. Don't give it a gateway's name: it can replace the gateway's entry. Runs started from command files are recorded as `unverified`, not yours. `MCP_SERVER_NAME=<name>` in the environment does the same thing. For command files that call a gateway, see [The other way: command files](../mcp-proxy-setup.md#4-the-other-way-command-files). |
| `--design`, `--pm`, `--hr` | off     | Also install that [pack](../packs.md): design and UI, product managers, recruiting. The Developer pack is always installed.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Which skills become commands

A skill is offered to Claude Code when **either** of these is true:

1. A workflow launcher exists for it in `.agents/workflows/`,
   `.agents/pm-workflows/`, or `.agents/hr-workflows/`.
2. It is `surface: public` **and** its `modes` include `mcp`.

The skill must also belong to one of your [packs](../packs.md): the Developer
pack, plus `--design`, `--pm` or `--hr` if you added them. `get_skills` still
loads any skill by name.

This is the same agent-agnostic rule every installer adapter uses, read from
`.ai/agent-surfaces.json`. It means `surface: internal` skills stay out of your
command picker unless a workflow deliberately exposes them, and skills that
never declared themselves MCP-callable are never offered through an MCP-backed
command. See [Skill Readiness](../skill-readiness.md) for how the gating fields
work.

## Uninstalling

```bash
rm -rf ~/.claude/commands/tls
claude mcp remove tls --scope user              # init or install.sh
claude mcp remove tech-lead-stack --scope user  # an older install
```

`npx -y tech-lead-stack@latest uninstall --apply` removes every entry that
starts the toolbox from npm, whatever its name, including a prompts-only `tls`
entry. It also takes out the read guard. An entry that starts a clone is left:
remove it with the lines above, or with
[`lead-clean --global --apply`](../install-and-uninstall.md#removing-the-editor-setup-on-every-platform).
The `rm` and `claude mcp remove` lines above leave the guard in `settings.json`.
