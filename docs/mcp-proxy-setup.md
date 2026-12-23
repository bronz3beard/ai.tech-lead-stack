# Running the stack behind an upstream MCP proxy

This document covers what changes when a gateway (an MCP proxy) sits in front of
the tech-lead-stack MCP server: what you set up, what the toolbox sets up, and
why slash commands are affected.

It works with any gateway that starts or forwards to another MCP server. The
examples call it `my-gate`. **The toolbox never edits a gateway's own
settings**, and it knows no gateway by name: you add the toolbox to your gateway
the way the gateway's guide says.

---

## 1. The two topologies

The MCP server is a standalone artifact (`dist/mcp-server.mjs`). A client can
reach it in one of two shapes.

### Direct

The client launches this stack itself.

```
Claude Code  ──spawns──▶  tls  (tools and prompts)
```

`init` registers it as `tls` (so does `install.sh`, which runs `init` for Claude
Code), and the agent sees its tools as:

```
mcp__tls__get_skills
mcp__tls__list_skills
```

The same entry serves the skills as MCP prompts, which Claude Code lists as
`/tls:<skill> (MCP)`. This is the default and needs nothing from this document.

### Behind a gateway

A gateway is registered with the client instead. The gateway starts, or forwards
to, this stack.

```
Claude Code  ──spawns──▶  my-gate  ──forwards tools──▶  toolbox MCP (all)
     │
     └──────spawns──▶  tls  (TLS_SERVE=prompts: slash commands only, no tools)
```

**For tools, the client never sees the toolbox's own name.** It only knows the
gateway, so this stack's tools come under the _gateway's_ name:

```
mcp__my-gate__get_skills
mcp__my-gate__list_skills
```

The second, prompts-only `tls` entry is needed only when the gateway does not
pass MCP prompts on (see
[Slash commands beside a gateway](#slash-commands-beside-a-gateway)).

**The gateway's environment reaches this stack.** A gateway that starts the
stack usually passes its own environment down, and dotenv never overrides a
variable that is already set, so any setting the stack reads must be set for the
gateway's process or in your settings file (`~/.tech-lead-stack/.env`) before
the gateway starts it.

---

## 2. Setting it up

### Step 1: print the toolbox's entry

From a clone (build it once with `pnpm run mcp:build`):

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs mcp-entry
```

Without a clone, `npx -y tech-lead-stack@latest mcp-entry`. Add `--json` for the
entry alone:

```json
{
  "command": "node",
  "args": ["/abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs"],
  "env": {}
}
```

From a clone the entry starts that clone; from npm it starts
`npx -y tech-lead-stack@<major>`.

### Step 2: add it to your gateway

Put that entry where your gateway's guide says its downstream servers go: a
setting in its client entry (for example a `DOWNSTREAM_MCP` value holding the
entry as JSON), or the gateway's own config file. The toolbox does not do this
for you.

Register the gateway at **user scope** so it applies to every project.

### Step 3: run `init --behind-gateway`

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs init --behind-gateway
```

`init` writes no tools entry, prints the entry from Step 1 again, and asks one
question: **"Does your gateway pass MCP prompts?"**

- **Yes**: the skills come through the gateway as its prompts. `init` adds
  nothing for them.
- **No** (or you ran it with `--yes` or `--dry-run`, where it assumes No): in
  Claude Code it adds a prompts-only `tls` entry, so the slash commands still
  work. Plan line:

```
  • Claude Code: add a "tls" entry that serves only the slash commands; you put the toolbox behind your gateway
```

The rest of `init` runs as usual: your settings file, the project's workflows,
RTK.

### Step 4: restart every MCP client

Claude Code caches its tool list per session. Quit and reopen every window, or
use `/mcp` to reconnect.

### Step 5: verify

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs doctor
#   ✓ Claude Code: connected through gateway "my-gate" from a downloaded folder; slash commands from "tls". To detach the toolbox, delete DOWNSTREAM_MCP from "my-gate" by hand.
```

Then ask the client to list the tech-lead-stack skills. The tools appear as
`mcp__my-gate__<tool>`.

### Without a clone: start the stack with npx

Nothing needs cloning or building: the published `tech-lead-stack` package
starts the server straight from npm. You need Node.js 22.5 or later (`node -v`).
Run Steps 1 and 3 with `npx -y tech-lead-stack@latest` in place of
`node …/mcp-server.mjs`. The entry pins the current major version (for example
`tech-lead-stack@2`), so updates within it arrive by themselves.

Features that need API keys read them from your settings file, or from the
gateway's environment when it passes it down (§1). For example,
`ANTHROPIC_API_KEY` and `GEMINI_API_KEY` together turn on `reflexion_loop`.

### Slash commands beside a gateway

Claude Code names a prompt after the server key it came from
(`/<key>:<prompt>`). A gateway that forwards only tools cannot pass MCP prompts
on, so behind it there would be no verified slash commands. Renaming the gateway
to `tls` is no fix: the gateway names the tools after itself.

The prompts-only `tls` entry solves this without touching the gateway. It starts
the same toolbox with `TLS_SERVE=prompts`:

- That process serves only prompts and lists no tools, so no tool is listed
  twice. The gateway keeps serving every tool exactly as before, and never
  learns about the second entry.
- Your skills appear as `/tls:<skill> (MCP)`. Picking one records the run as
  started by you (`invokedBy: user`); a `get_skills` call through the gateway
  records it as started by an agent.
- `init` then writes no `~/.claude/commands/tls/` files and removes earlier
  ones, so no command is listed twice.
- `doctor` reports the entry as "slash commands from tls", not as a second
  connection, and warns if it is the only toolbox entry.

`TLS_SERVE` accepts `all` (or unset: tools and prompts) and `prompts`. Any other
value stops the server rather than serving the wrong set.

**A gateway that already starts the toolbox.** When you run `init` without
`--behind-gateway` and a gateway's `DOWNSTREAM_MCP` already starts the toolbox,
`init` sees it (by `tech-lead-stack` or `mcp-server.mjs` in that value, never by
the gateway's name), leaves the gateway as it is, and in Claude Code adds the
prompts-only `tls` entry beside it, starting the same command. A gateway that
reaches the toolbox by URL gets no prompts-only entry; its command files stay.

---

## 3. What `init` and `uninstall` never do

- **Edit a gateway.** `init` never writes into a gateway's entry, and run from a
  clone it moves only its own entries from npm onto the clone. If your gateway
  still starts the toolbox from npm and you want the clone, change the gateway's
  entry yourself (Step 1 prints the clone's entry).
- **Detach a gateway.** `uninstall` and `cleanup.sh --global` leave a gateway's
  entry byte-for-byte as it is and say what to delete by hand: the gateway's
  `DOWNSTREAM_MCP` (or its own setting for downstream servers).
- **Look beyond user scope.** `init` reads the user-scope servers in
  `~/.claude.json`. A gateway registered for one project only is not seen.

---

## 4. Command files for a hand-set proxy (`--mcp-name`)

Two equivalent forms:

```bash
./install.sh --link --ide-only --mcp-name my-gate
MCP_SERVER_NAME=my-gate ./install.sh --link --ide-only
```

These register the toolbox under that name (if nothing reaches this checkout
yet) and write `~/.claude/commands/tls/` files that call `mcp__<name>__<tool>`.
The commands are then agent calls, not MCP prompts, so runs started from them
are recorded as `unverified`, not `user`.

`install.sh` is a shell script and does **not** read `.env`. Exporting the value
or passing the flag is what makes it take effect.

Reach for it only when your gateway does not pass prompts and you do not want
the prompts-only entry, or you are deliberately registering a second,
separately-named server.

### Why the name matters for command files

A generated command file (`~/.claude/commands/tls/*.md`) does not call this
stack. It tells the agent to call a **tool**, named in full:

```markdown
You MUST call the MCP `mcp__my-gate__get_skills` tool.
```

That name has to match what the client exposes. If the files say
`mcp__tls__get_skills` while the client only knows `my-gate`, the agent is told
to call a tool that exists in no session, and nothing errors: the command simply
appears not to work.

The name chosen at install is recorded in `~/.tech-lead-stack/installed.json`,
and the automatic refresh keeps using it: the gateway starts the toolbox server
at each session, and that server rewrites the commands with the same tool names.
If you later rename the gateway, run the installer again. A toolbox reached over
HTTP runs on another machine and cannot refresh local files.

---

## 5. When you change gateways

Any change to how the client reaches this stack (adding a gateway, removing one,
renaming it, moving from project to user scope) needs the setup run again:

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs init --behind-gateway
# then restart every MCP client
```

With `--mcp-name`, run `install.sh` again with the new name instead: its command
files name the old one. The generator stages into a temporary directory and
swaps atomically, so a failure part-way through leaves the previous set intact.

---

## 6. Diagnosing a broken setup

**Symptom: a `/tls:<name>` command runs but the agent cannot find the tool.**

Only command files (`--mcp-name`) bake a tool name. The baked name and the
registered name disagree. Compare them:

```bash
# What the commands ask for:
grep -rho "mcp__[a-z0-9-]*__" ~/.claude/commands/tls/ | sort | uniq -c

# What the client actually has registered:
node -e "const c=require(require('os').homedir()+'/.claude.json'); console.log(Object.keys(c.mcpServers||{}))"
```

If they differ, regenerate (§5). If they match and it still fails, the client
has not been restarted since the change.

**Symptom: the toolbox is listed twice.**

`init` ran before the toolbox was behind your gateway (or without
`--behind-gateway`, where it cannot see the gateway's downstream servers), so it
added its own `tls` server. Delete that `tls` entry by hand, then run
`init --behind-gateway`. A `tls` entry with `TLS_SERVE=prompts` is not a second
tools server: it lists no tools.

**Symptom: `doctor` does not see the toolbox behind the gateway.**

The gateway's `DOWNSTREAM_MCP` names neither `tech-lead-stack` nor
`mcp-server.mjs`, or the gateway keeps its downstream servers in its own config
file. The toolbox still works; `doctor` cannot confirm it. Ask the client to
list the tech-lead-stack skills instead.

**Symptom: `list_skills` works but `get_skills` fails on a name it listed.**

Unrelated to the gateway: that is a skill-resolution problem. See
`docs/skill-readiness.md` and the `agent-surfaces.json` drift gate.

---

## 7. Related

- `docs/running-the-mcp-server.md` → "Three Ways to Run the Tech-Lead-Stack MCP"
  (Path B is this topology).
- `.env.example` → the `MCP SERVER & UPSTREAM PROXY` section.
- `packages/core/src/cli/init-plan.ts` → the rules `init` (and `install.sh`)
  follow, at the top of the file.
- `scripts/generate-ide-commands.mjs` → the `--server` flag this all feeds.
