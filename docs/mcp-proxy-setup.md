# Use the toolbox behind a gateway

[← Back to the README](../README.md)

**Do you need this page?** Only if you run a **gateway**: a program that sits
between your coding app and your tools, for example to shorten long results or
to reach many tool servers through one. No gateway? Then
`npx -y tech-lead-stack@latest init` sets everything up and you can stop here.

This page works for any gateway. The steps call yours `my-gate`;
[section 7](#7-examples-with-slm-gate) shows each step with a real one,
[slm-gate](https://github.com/zenithfoundry/slm-gate). **The toolbox never edits
your gateway's settings**: you add the toolbox to it yourself.

**On this page**

1. [How it fits together](#1-how-it-fits-together)
2. [Set it up](#2-set-it-up)
3. [What the toolbox leaves alone](#3-what-the-toolbox-leaves-alone)
4. [The other way: command files](#4-the-other-way-command-files)
5. [When you change your gateway](#5-when-you-change-your-gateway)
6. [Fix a broken setup](#6-fix-a-broken-setup)
7. [Examples with slm-gate](#7-examples-with-slm-gate)
8. [Related](#8-related)

**Words used here**

| Word                 | What it means                                                                                                   |
| :------------------- | :-------------------------------------------------------------------------------------------------------------- |
| **Toolbox**          | Tech-Lead Stack: the program that gives your coding app its skills.                                             |
| **MCP**              | The standard way a coding app talks to programs like the toolbox. Such a program is an "MCP server".            |
| **Gateway**          | A program the app talks to instead; it passes the app's requests on to the toolbox. Also called an "MCP proxy". |
| **Skill**            | A written, step-by-step playbook your assistant follows, such as `plan`.                                        |
| **Entry**            | A few lines of settings that say how to start a server. Claude Code keeps its entries in `~/.claude.json`.      |
| **Tool**             | Something your assistant can call by itself, such as `get_skills`.                                              |
| **Slash command**    | Something **you** pick from the `/` menu, such as `/tls:plan`. The toolbox serves these as "MCP prompts".       |
| **Clone**            | Your own copy of this repository, in a folder. The other way to install is from npm, with nothing to download.  |
| **`DOWNSTREAM_MCP`** | The setting in which some gateways, slm-gate included, keep the entry of the server behind them.                |

---

## 1. How it fits together

### Without a gateway

Your app starts the toolbox itself, from an entry named `tls`. That one entry
gives you everything: the tools and the slash commands.

```mermaid
flowchart LR
  app["Claude Code"] -->|"tools + slash commands"| tls["tls<br/>the toolbox"]
```

Your assistant sees each tool under the entry's name, such as
`mcp__tls__get_skills`, and you see the commands as `/tls:<skill> (MCP)`. `init`
sets this up, and you need nothing else from this page.

**See it:** [Example 1](#example-1-no-gateway)

### With a gateway

Your app starts the gateway, and the gateway starts the toolbox.

```mermaid
flowchart LR
  app["Claude Code"] -->|"tools"| gate["my-gate<br/>your gateway"]
  gate -->|"passes tools on"| toolbox["the toolbox"]
  app -->|"slash commands only"| tls["tls<br/>the toolbox again,<br/>with no tools"]
```

Two things change:

- **The tools take the gateway's name.** Your app only knows the gateway, so the
  same tool is now `mcp__my-gate__get_skills`.
- **There can be a second, small entry named `tls`.** Many gateways pass on
  tools but not slash commands. This entry brings the commands back; see
  [Slash commands beside a gateway](#slash-commands-beside-a-gateway).

**See it:** [Example 2](#example-2-slm-gate-in-front-of-the-toolbox)

---

## 2. Set it up

The commands below are for npm and need Node.js 26 or later (`node -v` shows
yours). Run them in a terminal, from your project's folder. **With a clone**,
run `pnpm install` in it once (this also builds it), then write
`node /full/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs` wherever
a command says `npx -y tech-lead-stack@latest`.

### Step 1: print the toolbox's entry

```bash
npx -y tech-lead-stack@latest mcp-entry
```

It prints the lines your gateway needs to start the toolbox. Add `--json` to get
those lines and nothing else. Run from npm, the entry starts the npm package;
run from a clone, it starts that clone.

### Step 2: give the entry to your gateway

Put it where your gateway's own guide says. That is usually one of two places:

- a setting inside the gateway's entry in your app, such as `DOWNSTREAM_MCP`; or
- the gateway's own settings file.

Add the gateway to your app for **all** your projects (Claude Code calls this
"user scope"), not for one project only.

**See steps 1 and 2:** [Example 3](#example-3-give-slm-gate-the-toolboxs-entry)

### Step 3: run `init --behind-gateway`

```bash
npx -y tech-lead-stack@latest init --behind-gateway
```

It asks **"Does your gateway pass MCP prompts?"**, which means "do the slash
commands come through your gateway too?" Then it shows its plan and waits for
your yes. It adds no second copy of the tools.

- **No, or you're not sure:** press Enter. In Claude Code, `init` adds the small
  `tls` entry for the slash commands.
- **Yes:** `init` adds nothing for them. Your commands come through the gateway,
  under its name.

**One exception:** if `init` can see the toolbox in your gateway's
`DOWNSTREAM_MCP`, it adds the `tls` entry whatever you answer. If your gateway
passes the commands on too, delete the `tls` entry afterwards, and again after
any later `init`.

With `--yes` or `--dry-run` it doesn't ask, and assumes No. The rest of `init`
runs as usual: your settings file, your project's workflow files (they launch
the skills) and RTK (a tool that shortens command output).

**See it:** [Example 4](#example-4-the-slash-commands-entry)

### Step 4: restart your coding app

Close every window and open it again. An app reads its list of tools only when
it starts. In Claude Code, `/mcp` can reconnect instead.

### Step 5: check it

```bash
npx -y tech-lead-stack@latest doctor
```

Look for a line that says Claude Code is connected through your gateway. Then
ask your assistant to "list the tech-lead-stack skills".

**See it:** [Example 5](#example-5-check-it-with-doctor)

### Without a clone: start the stack with npx

There is nothing to download or build: every command above works as written. The
entry names the main version (for example `tech-lead-stack@3`), so smaller
updates arrive by themselves.

### Settings and API keys

The toolbox reads its settings from `~/.tech-lead-stack/.env`. Put your API keys
there; that works with every gateway. Some gateways also hand their own settings
to the toolbox, and then the gateway's value wins. Others, slm-gate included,
hand over none of their own settings.

### Slash commands beside a gateway

Claude Code names a command after the entry it came from, so the commands need
an entry named `tls` to be called `/tls:…`. That is all the small entry does. It
starts the same toolbox with one extra setting, `TLS_SERVE=prompts`, which means
"slash commands only":

- It lists no tools, so nothing appears twice. The gateway serves every tool as
  before and doesn't know about this entry.
- A skill you pick this way is recorded as started by you. One your assistant
  loads by itself is recorded as started by an agent.
- `init` then writes no command files in `~/.claude/commands/tls/`, and removes
  ones it wrote before.

`TLS_SERVE` can be `prompts` or `all` (the same as leaving it out). With any
other value the toolbox refuses to start.

**Your gateway already starts the toolbox?** Plain `init` notices when it can
see that in the gateway's `DOWNSTREAM_MCP`. It leaves the gateway alone and adds
the small `tls` entry, which starts the toolbox the same way your gateway does.
If your gateway reaches the toolbox at a web address, `init` adds no such entry
and keeps your command files.

It recognises the toolbox only if that value contains `tech-lead-stack` or
`mcp-server.mjs`. If yours doesn't, use `--behind-gateway` the first time; later
runs keep it. To connect your apps directly again, run
`init --no-behind-gateway`.

**See it:** [Example 4](#example-4-the-slash-commands-entry)

---

## 3. What the toolbox leaves alone

- **Your gateway's settings.** `init` never changes them. If the gateway starts
  the toolbox from npm and you want your clone instead, change it by hand with
  the entry from [step 1](#step-1-print-the-toolboxs-entry).
- **The link between the two when you uninstall.** `uninstall` and
  [`cleanup.sh --global`](../scripts/cleanup.sh) leave the gateway as it is and
  tell you what to delete by hand, usually its `DOWNSTREAM_MCP`.
- **Gateways added to one project only.** `init` looks only at the entries for
  all your projects, so it doesn't see those.

**See it:** [Example 6](#example-6-take-the-toolbox-out-again)

---

## 4. The other way: command files

Most people don't need this. Use it only if your gateway doesn't pass on slash
commands **and** you don't want the small `tls` entry. It needs a clone:

```bash
node scripts/generate-ide-commands.mjs --server my-gate \
  --out ~/.claude/commands/tls --agent claude-code --record
```

Run it from your clone's folder. If you have the small `tls` entry, delete it
first, or each command is listed twice. Don't run `init` afterwards: it can add
that entry again and remove these files.

This command writes files only and doesn't touch your app's settings. Don't use
`install.sh --mcp-name my-gate` for this: it can replace the entry called
`my-gate` with the toolbox.

You get one file per command in `~/.claude/commands/tls/`. Each file tells your
assistant which tool to call, by its full name:

```markdown
Load the skill `planning-expert` with the `mcp__my-gate__get_skills` tool …
```

- **The name must match your gateway's name in the app.** If it doesn't, the
  assistant is sent to a tool that doesn't exist, and the command seems to do
  nothing.
- **The files stay up to date by themselves**, and keep the name you chose. If
  you rename the gateway, run the command again. A toolbox at a web address
  can't update files on your computer.
- **Runs are recorded as `unverified`**, because a file can't prove that you
  picked the command.

**See it:** [Example 7](#example-7-command-files-that-call-slm-gate)

---

## 5. When you change your gateway

You added, removed or renamed a gateway, or moved it from one project to all of
them? Run `init` again, then restart your coding app:

```bash
npx -y tech-lead-stack@latest init --behind-gateway
```

If you use [command files](#4-the-other-way-command-files), run that command
again with the new name instead. If it fails part-way, your old files are still
there.

---

## 6. Fix a broken setup

### A `/tls:` command runs, but the assistant can't find the tool

This happens only with [command files](#4-the-other-way-command-files). The name
in the files and the name in your app differ. Compare them:

```bash
# The name the command files use:
grep -rho "mcp__[a-z0-9-]*__" ~/.claude/commands/tls/ | sort | uniq -c

# The names your app knows:
node -e "const c=require(require('os').homedir()+'/.claude.json'); console.log(Object.keys(c.mcpServers||{}))"
```

- **They differ:** run the setup again
  ([section 5](#5-when-you-change-your-gateway)).
- **They match:** restart your coding app.

**See it:** [Example 7](#example-7-command-files-that-call-slm-gate)

### Every tool is listed twice

Your app has a full `tls` entry **and** the gateway. That happens when `init`
ran before the toolbox was behind the gateway, or for the first time without
`--behind-gateway`. Delete the `tls` entry, then run `init --behind-gateway`. A
`tls` entry with `TLS_SERVE=prompts` is fine: it has no tools.

**See it:** [Example 4](#example-4-the-slash-commands-entry) shows the entry you
should end up with.

### `doctor` doesn't see the toolbox behind the gateway

`doctor` can only look inside your app's entries. If your gateway keeps the
toolbox in its own settings file, `doctor` can't see it there. Ask your
assistant to "list the tech-lead-stack skills": if it can, all is well. If you
never ran `init --behind-gateway`, don't follow a `doctor` tip to run plain
`init`: that would add the tools a second time.

**See it:** [Example 5](#example-5-check-it-with-doctor)

### `list_skills` works, but `get_skills` fails for a skill it listed

That isn't the gateway: something is wrong with the skill itself. See
[Skill readiness](skill-readiness.md) and
[`.ai/agent-surfaces.json`](../.ai/agent-surfaces.json), the list of skills each
app gets.

---

## 7. Examples with slm-gate

[slm-gate](https://github.com/zenithfoundry/slm-gate) is a gateway that shortens
long results on your own computer before your assistant reads them. These
examples use Claude Code and a clone in `/Users/you/code/tech-lead-stack`;
change that path to yours. The toolbox doesn't need slm-gate and treats it like
any other gateway.

First install slm-gate and its local models: steps 1 to 4 of
[its install guide](https://github.com/zenithfoundry/slm-gate/blob/main/docs/npm/install.md).

| Example                                                             | Goes with                                                                                       |
| :------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------- |
| [1. No gateway](#example-1-no-gateway)                              | [Without a gateway](#without-a-gateway)                                                         |
| [2. slm-gate in front](#example-2-slm-gate-in-front-of-the-toolbox) | [With a gateway](#with-a-gateway)                                                               |
| [3. Give it the entry](#example-3-give-slm-gate-the-toolboxs-entry) | [Step 1](#step-1-print-the-toolboxs-entry), [step 2](#step-2-give-the-entry-to-your-gateway)    |
| [4. Slash commands](#example-4-the-slash-commands-entry)            | [Step 3](#step-3-run-init---behind-gateway), [Slash commands](#slash-commands-beside-a-gateway) |
| [5. Check it](#example-5-check-it-with-doctor)                      | [Step 5](#step-5-check-it), [Fix a broken setup](#6-fix-a-broken-setup)                         |
| [6. Take it out](#example-6-take-the-toolbox-out-again)             | [What the toolbox leaves alone](#3-what-the-toolbox-leaves-alone)                               |
| [7. Command files](#example-7-command-files-that-call-slm-gate)     | [The other way: command files](#4-the-other-way-command-files)                                  |

### Example 1: no gateway

_Goes with [Without a gateway](#without-a-gateway)._

`~/.claude.json` has one entry, and it does everything:

```json
{
  "mcpServers": {
    "tls": {
      "command": "node",
      "args": [
        "/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs"
      ]
    }
  }
}
```

- **Your assistant calls:** `mcp__tls__get_skills`
- **You type:** `/tls:plan`

### Example 2: slm-gate in front of the toolbox

_Goes with [With a gateway](#with-a-gateway)._

`~/.claude.json` now has two entries. This is what you'll have when you've done
all the steps:

```json
{
  "mcpServers": {
    "slm-gate": {
      "command": "slm-gate",
      "args": ["mcp"],
      "env": {
        "DOWNSTREAM_MCP": "{\"command\":\"node\",\"args\":[\"/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs\"]}",
        "TLS_ADAPTER": "on"
      }
    },
    "tls": {
      "command": "node",
      "args": [
        "/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs"
      ],
      "env": { "TLS_SERVE": "prompts" }
    }
  }
}
```

- **`slm-gate`** gives your assistant the tools. Its `DOWNSTREAM_MCP` says how
  to start the toolbox. `TLS_ADAPTER=on` tells it that this toolbox is the one
  behind it, so it leaves the skills' check steps intact when it shortens text.
- **`tls`** gives you the slash commands, and nothing else.
- **Your assistant calls:** `mcp__slm-gate__get_skills`
- **You type:** `/tls:plan`, exactly as before

### Example 3: give slm-gate the toolbox's entry

_Goes with [step 1](#step-1-print-the-toolboxs-entry) and
[step 2](#step-2-give-the-entry-to-your-gateway)._

Step 1 prints this from a clone:

```json
{
  "command": "node",
  "args": ["/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs"],
  "env": {}
}
```

For step 2, slm-gate wants the same thing on one line, as the value of
`DOWNSTREAM_MCP`. This adds slm-gate to Claude Code for all your projects, with
the toolbox behind it:

```bash
claude mcp add-json --scope user slm-gate '{"command":"slm-gate","args":["mcp"],"env":{"DOWNSTREAM_MCP":"{\"command\":\"node\",\"args\":[\"/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs\"]}","TLS_ADAPTER":"on"}}'
```

The `\"` marks are needed because the entry is stored as text inside another
entry.

Already have slm-gate in Claude Code? Do this first:

1. Run `claude mcp get slm-gate` and note the settings it has.
2. Run `claude mcp remove slm-gate --scope user`.
3. Add those settings to the `env` part of the command above.

slm-gate can also keep `DOWNSTREAM_MCP` and `TLS_ADAPTER` in its own settings
file. Its guide shows how:
[Connect a toolbox](https://github.com/zenithfoundry/slm-gate/blob/main/docs/npm/install.md#connect-a-toolbox).

### Example 4: the slash commands entry

_Goes with [step 3](#step-3-run-init---behind-gateway) and
[Slash commands beside a gateway](#slash-commands-beside-a-gateway)._

slm-gate doesn't pass on slash commands unless you turn that on, so press Enter
(No) when `init --behind-gateway` asks. Its plan then says:

```text
• Claude Code: add a "tls" entry beside "slm-gate" that serves only the slash commands (/tls:<skill>), recorded as yours; "slm-gate" keeps serving the tools
```

and it adds this entry, starting the toolbox the same way slm-gate does:

```json
"tls": {
  "command": "node",
  "args": ["/Users/you/code/tech-lead-stack/packages/core/dist/mcp-server.mjs"],
  "env": { "TLS_SERVE": "prompts" }
}
```

**If slm-gate passes the commands on.** With
`DOWNSTREAM_PROMPTS_AND_RESOURCES=on` in slm-gate's settings, they come through
slm-gate, under its name: `/slm-gate:plan`. Answer Yes. With the entry from
Example 3, `init` still adds `tls`: delete that entry, or you get every command
twice.

### Example 5: check it with doctor

_Goes with [step 5](#step-5-check-it) and
[Fix a broken setup](#6-fix-a-broken-setup)._

When everything is in place, `doctor` prints:

```text
✓ Claude Code: connected through gateway "slm-gate" from a downloaded folder; slash commands from "tls". To detach the toolbox, delete DOWNSTREAM_MCP from "slm-gate" by hand.
```

"From a downloaded folder" means it runs from your clone.

If `DOWNSTREAM_MCP` is in slm-gate's own settings file (`~/.slm-gate/.env`),
`doctor` can't see it and prints this instead, even when all is well:

```text
! Claude Code: only the slash commands entry "tls" is set up; the toolbox's tools are not
```

Ask your assistant to "list the tech-lead-stack skills" to be sure.
`slm-gate doctor` also checks that the toolbox starts.

### Example 6: take the toolbox out again

_Goes with [What the toolbox leaves alone](#3-what-the-toolbox-leaves-alone)._

Delete `DOWNSTREAM_MCP` and `TLS_ADAPTER` from the `slm-gate` entry by hand.
slm-gate keeps working, without the toolbox:

```json
"slm-gate": {
  "command": "slm-gate",
  "args": ["mcp"]
}
```

Then delete the `tls` entry too, and restart Claude Code.

### Example 7: command files that call slm-gate

_Goes with [The other way: command files](#4-the-other-way-command-files)._

Delete the `tls` entry from
[Example 2](#example-2-slm-gate-in-front-of-the-toolbox) first. Then, in your
clone's folder:

```bash
node scripts/generate-ide-commands.mjs --server slm-gate \
  --out ~/.claude/commands/tls --agent claude-code --record
```

Each file in `~/.claude/commands/tls/` now names slm-gate's tool:

```markdown
Load the skill `planning-expert` with the `mcp__slm-gate__get_skills` tool …
```

The first check in [section 6](#6-fix-a-broken-setup) should then find only
`mcp__slm-gate__`, and the second should list `slm-gate`.

---

## 8. Related

- [Three ways to run the MCP server](running-the-mcp-server.md#three-ways-to-run-the-tech-lead-stack-mcp):
  this page is its Path B.
- [`.env.example`](../.env.example): every setting, with a section called "MCP
  SERVER & UPSTREAM PROXY".
- [`packages/core/src/cli/init-plan.ts`](../packages/core/src/cli/init-plan.ts):
  the rules `init` and [`install.sh`](../install.sh) follow, listed at the top
  of the file.
- [`scripts/generate-ide-commands.mjs`](../scripts/generate-ide-commands.mjs):
  writes the command files; its `--server` option is the name from section 4.
- [Claude Code setup](editors/claude-code.md): the entries and files `init`
  writes for Claude Code.
- [Set this up with an AI assistant](agent-setup.md): a prompt that does all of
  this with you, gateway included.
