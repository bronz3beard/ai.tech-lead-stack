# tech-lead-stack

The MCP server for the
[Tech-Lead Stack](https://github.com/bronz3beard/ai.tech-lead-stack): agent
skills and workflows for tech leads, product managers and HR, served to any
MCP-capable editor or agent. The skills are bundled; nothing else needs to be
cloned.

Requires Node.js 22.5 or later.

## Set it up

```bash
npx -y tech-lead-stack@latest init
```

It finds the editors on this computer (Claude Code, Claude Desktop, Cursor,
Continue, Cline, Gemini), shows what it will change, and asks once. It adds the
toolbox to each editor, or puts it behind a gateway such as slm-gate if you
already use one, so no tool is listed twice. It never replaces a connection you
already have; an entry still named `tech-lead-stack` in Claude Code is renamed
`tls`. It also installs:

- Claude Code's `/tls:*` slash commands. The server serves every skill as an MCP
  prompt, and Claude Code lists them after the entry's name, `tls`. Behind a
  gateway, `init` adds a second `tls` entry that serves only these commands
  (`TLS_SERVE=prompts`), so the gateway keeps serving every tool. A command you
  pick this way is recorded as started by you;
- Cursor skills and Continue prompts;
- the workflow files, into the project you run it from (Antigravity and Gemini
  read them there);
- RTK, which cuts the tokens your assistant spends reading command output. It is
  a checked download of a tested version, turned on for Claude Code.

Then it creates your settings file and, if you like, asks for your dashboard's
address and an agent token (for usage metrics) and API keys. Tokens and keys are
not shown as you type.

`--dry-run` only shows the plan. `--yes` accepts the recommended choices without
questions, for AI assistants and scripts. `--no-rtk` and `--no-project` skip
those parts. Restart your editors afterwards. The copied files then stay current
by themselves: each time the server starts on a new release, it updates them
(new commands appear from the next session). Any you edited are left alone;
`TLS_AUTO_REFRESH=0` turns this off.

To remove it all: `npx -y tech-lead-stack@latest uninstall` shows what it would
remove, and `--apply` removes it. Your settings file and RTK are kept.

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

### Behind a gateway such as slm-gate

If your editor already talks to a gateway, let the gateway start this server
instead of registering it a second time. For slm-gate, add these two values to
the `env` block of your existing `slm-gate` entry, then restart your editor:

```json
"TLS_ADAPTER": "on",
"DOWNSTREAM_MCP": "{\"command\":\"npx\",\"args\":[\"-y\",\"tech-lead-stack@2\"]}"
```

`@2` pins the current major version; `init` writes the right one for you.

The tools then appear under the gateway's name, such as
`mcp__slm-gate__list_skills`. For the slash commands, also add a `tls` entry
that runs the same command with `"env": { "TLS_SERVE": "prompts" }`; it serves
only the commands. See
[Running the stack behind an upstream MCP proxy](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/mcp-proxy-setup.md#without-a-clone-start-the-stack-with-npx).

## Check your setup

```bash
npx -y tech-lead-stack@latest doctor
```

It checks Node.js, your settings file, which features your keys turn on, whether
the dashboard accepts your agent token for usage metrics (a check that records
nothing), and how each editor on this computer reaches the toolbox, then says
what to do about anything missing. It only reads; nothing is changed. Add
`--json` to get the same report for an AI assistant.

## Settings and API keys

Put settings in one file, `~/.tech-lead-stack/.env`, and every editor uses them.
A value in an editor's MCP `env` block wins over the file, for that editor only.
The server never reads the `.env` of the project you have open; that file
belongs to your app.

Tools that call models themselves, such as the reflexion loops, need the
matching API keys (for example `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`). See
[Configuration](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/configuration.md).

## Usage metrics

Run the web app
([on your own machine](https://github.com/bronz3beard/ai.tech-lead-stack/blob/main/docs/web-app.md#run-it-on-your-own-machine)
or hosted), create an agent token with **Send usage events** under Settings →
Agent Tokens, and add both to `~/.tech-lead-stack/.env`:

```bash
TECH_LEAD_STACK_URL="https://<your dashboard>"   # http only for localhost
TECH_LEAD_API_KEY="tls_..."
```

Every skill and tool call is then sent to the web app, which records who sent
it. Without both, nothing is recorded and everything else works.

## Verify the package

Every release is built and published by GitHub Actions with npm provenance:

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
