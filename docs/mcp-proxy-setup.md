# Running the stack behind an upstream MCP proxy

This document covers what changes when a gateway sits in front of the
tech-lead-stack MCP server, why slash commands are affected, and how the
installer handles it.

It uses **slm-gate** as the worked example throughout because it is the
reference implementation. **Nothing here is specific to slm-gate.** Every rule,
every detection mechanism, and every command below applies unchanged to any
proxy that forwards to this stack.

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

### Behind a proxy

A gateway process is registered with the client instead. The gateway spawns or
forwards to this stack downstream.

```
Claude Code  ──spawns──▶  slm-gate  ──forwards tools──▶  toolbox MCP (all)
     │
     └──────spawns──▶  tls  (TLS_SERVE=prompts: slash commands only, no tools)
```

**For tools, the client never sees the toolbox's own name.** It only knows about
the gateway. This stack's tools are re-exported under the _gateway's_ name:

```
mcp__slm-gate__get_skills
mcp__slm-gate__list_skills
```

Substitute any other proxy's registered name and the shape is identical. The
second, prompts-only `tls` entry is optional; `init` adds it (see
[Slash commands beside a gateway](#slash-commands-beside-a-gateway)).

**The gateway's environment reaches this stack.** A gateway that spawns the
stack usually passes its own environment down, and dotenv never overrides a
variable that is already set, so any setting the stack reads must be set for the
gateway's process or in the stack's own `.env` before the gateway starts it.

---

## 2. Why this matters for slash commands

Registration and tool naming are two different things, and only one of them is
obvious.

A generated slash command (`~/.claude/commands/tls/*.md`) does not call this
stack. It contains an instruction to the agent to call a **tool**, named in
full:

```markdown
You MUST call the MCP `mcp__slm-gate__get_skills` tool.
```

That name has to match what the client actually exposes. If the commands say
`mcp__tls__get_skills` while the client only knows `slm-gate`, the agent is told
to call a tool that exists in no session.

**The failure is silent.** Nothing errors at install time, nothing errors at
startup. The command simply appears not to work, or the agent improvises
something else. With 63 generated commands, that is 63 quiet failures.

The name chosen at install is recorded in `~/.tech-lead-stack/installed.json`,
and the automatic refresh keeps using it: the gateway starts the toolbox server
at each session (slm-gate passes its environment through, so
`TLS_AUTO_REFRESH=0` reaches it too), and that server rewrites the commands with
the same tool names. If you later rename the gateway, re-run the installer. A
toolbox reached over HTTP (`DOWNSTREAM_MCP` with a `url`) runs on another
machine and cannot refresh local files.

### Slash commands beside a gateway

A gateway that forwards only tools cannot pass on MCP prompts, and Claude Code
names a prompt after the server key it came from (`/<key>:<prompt>`). So behind
slm-gate there would be no verified slash commands, and renaming the gateway to
`tls` would break it: slm-gate names its own tools `mcp__slm-gate__<tool>` and
rewrites tool references to that name.

`npx -y tech-lead-stack@latest init` solves this without touching the gateway.
It adds a second entry named `tls` that starts the same toolbox the gateway
starts (the gateway's `DOWNSTREAM_MCP` command, arguments and environment) with
`TLS_SERVE=prompts`:

- That process serves only prompts and lists no tools, so no tool is listed
  twice. The gateway keeps serving every tool exactly as before, so its own
  metrics, elision and ledger are unchanged, and it never learns about the
  toolbox.
- Your skills appear as `/tls:<skill> (MCP)`. Picking one records the run as
  started by you (`invokedBy: user`); a `get_skills` call through the gateway
  records it as started by an agent.
- `init` then writes no `~/.claude/commands/tls/` files and removes earlier
  ones, so no command is listed twice.
- `npx tech-lead-stack doctor` reports the entry as "slash commands from tls",
  not as a second connection, and warns if it is the only toolbox entry.

`TLS_SERVE` accepts `all` (or unset: tools and prompts) and `prompts`. Any other
value stops the server rather than serving the wrong set. A gateway that reaches
the toolbox by URL gets no prompts-only entry; its command files stay.

---

## 3. How the installers set it up

`init` sets up Claude Code beside a gateway, and so does `install.sh` without
`--mcp-name` (it runs `init` from its own checkout for Claude Code). There is no
flag to remember and no per-project configuration.

- **Finding the gateway.** A registered server whose `DOWNSTREAM_MCP` starts the
  toolbox (`tech-lead-stack` or `mcp-server.mjs` in it) is the gateway. It never
  looks for the string `slm-gate`, so any gateway that names its downstream that
  way is found. A gateway with an empty `DOWNSTREAM_MCP` is free: `init` puts
  the toolbox behind it.
- **The slash commands.** It adds the prompts-only `tls` entry described above
  and writes no command files, so no tool name is baked into anything.
- **Which copy runs.** Run from a clone, `init` registers that clone
  (`node <clone>/packages/core/dist/mcp-server.mjs`) and moves entries that
  start the toolbox from npm onto it, including the gateway's `DOWNSTREAM_MCP`
  (its other settings are kept). Run with `npx`, it registers
  `npx -y tech-lead-stack@<major>` and never replaces a clone.
- **One scope.** It reads the user-scope servers in `~/.claude.json`. A gateway
  registered for one project only is not changed; register it at user scope if
  you want it everywhere:

```bash
claude mcp add-json slm-gate '<server json>' --scope user
```

`install.sh --mcp-name <name>` is the exception: it writes
`~/.claude/commands/tls/` files whose commands call `mcp__<name>__<tool>`, for a
proxy you set up by hand (see §5).

---

## 4. Setting it up with slm-gate

Worked example. Adapt the command and the downstream-naming mechanism for a
different proxy.

### Step 1 — build the artifact

```bash
cd /path/to/tech-lead-stack
pnpm run mcp:build
```

### Step 2 — register the gateway with your client

This is **client** configuration (`~/.claude.json` for Claude Code). The gateway
is the registered server; this stack appears only inside `DOWNSTREAM_MCP`:

```json
{
  "mcpServers": {
    "slm-gate": {
      "command": "node",
      "args": ["/abs/path/to/small-language-model-gate/dist/mcp-gate/index.js"],
      "env": {
        "TLS_ADAPTER": "on",
        "DOWNSTREAM_MCP": "{\"command\":\"node\",\"args\":[\"/abs/path/to/tech-lead-stack/dist/mcp-server.mjs\"]}"
      }
    }
  }
}
```

Register it at **user scope** so it applies to every project.

Note that `/abs/path/to/tech-lead-stack` appears inside the value. That is what
the installer matches on.

### Step 3 — add the slash commands

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs init --ide claude-code
```

It shows the plan and asks once. Expected plan line:

```
  • Claude Code: add a "tls" entry beside "slm-gate" that serves only the slash commands (/tls:<skill>), recorded as yours; "slm-gate" keeps serving the tools
```

If the gateway still starts the toolbox from npm, the line says instead that it
will start the toolbox from this clone, in "slm-gate", and add the "tls" entry.
`./install.sh --link --ide-only --ide claude-code` does the same.

### Step 4 — restart every MCP client

Claude Code caches its tool list per session. Quit and reopen every window, or
use `/mcp` to reconnect.

### Step 5 — verify

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs doctor
#   ✓ Claude Code: connected through gateway "slm-gate" from a downloaded folder; slash commands from "tls"

# The client lists both servers:
#   /mcp   →  slm-gate   connected
#             tls        connected
```

### Without a clone: start the stack with npx

Already using slm-gate and only want the tools? Skip Steps 1 and 3. The
published `tech-lead-stack` package starts the server straight from npm, so
nothing needs cloning or building. You need Node.js 22.5 or later (`node -v`).

The quickest way: `npx -y tech-lead-stack@latest init`. It finds the free
slm-gate entry in each editor and sets the two values below for you, and in
Claude Code adds the prompts-only `tls` entry for the slash commands (see
[Slash commands beside a gateway](#slash-commands-beside-a-gateway); `--dry-run`
shows the plan first). To do it by hand instead, set these two values in the
`env` of your existing `slm-gate` entry:

```json
"TLS_ADAPTER": "on",
"DOWNSTREAM_MCP": "{\"command\":\"npx\",\"args\":[\"-y\",\"tech-lead-stack@2\"]}"
```

`@2` pins the current major version (updates within it arrive by themselves);
`init` writes the right one for you.

Features that need API keys read them from the same `env` block, because the
gateway passes its environment down (§1). For example, `ANTHROPIC_API_KEY` and
`GEMINI_API_KEY` together turn on `reflexion_loop`.

Restart the client (Step 4), then ask it to list the tech-lead-stack skills. The
tools appear as `mcp__slm-gate__<tool>`.

Setting the two values by hand gives you the tools only. `init` also adds the
`/tls:*` slash commands (as MCP prompts from the `tls` entry), Cursor skills,
Continue prompts, the project's workflows and RTK. Use slm-gate 1.3.0 or later:
older versions of `slm-gate doctor` report the `DOWNSTREAM_MCP` target file as
missing, because they read `-y` as a file path. The stack still starts either
way; check it with the skills request above.

---

## 5. Command files for a hand-set proxy (`--mcp-name`)

Two equivalent forms:

```bash
./install.sh --link --ide-only --mcp-name slm-gate
MCP_SERVER_NAME=slm-gate ./install.sh --link --ide-only
```

These register the toolbox under that name (if nothing reaches this checkout
yet) and write `~/.claude/commands/tls/` files that call `mcp__<name>__<tool>`.
The commands are then agent calls, not MCP prompts, so runs started from them
are recorded as `unverified`, not `user`.

`install.sh` is a shell script and does **not** read `.env`. Documenting the
value in `.env.example` records your topology; exporting it or passing the flag
is what makes it take effect.

Reach for it only when your proxy reaches this stack in a way `init` cannot see
(a fixed alias in the proxy's own config file, for instance), or you are
deliberately registering a second, separately-named server.

---

## 6. When you change proxies

Any change to how the client reaches this stack (adding a gateway, removing one,
renaming it, moving from project to user scope) needs the setup run again:

```bash
node /abs/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs init --ide claude-code
# then restart every MCP client
```

With `--mcp-name`, re-run `install.sh` with the new name instead: its command
files name the old one. The generator stages into a temporary directory and
swaps atomically, so a failure part-way through leaves the previous set intact.

---

## 7. Diagnosing a broken setup

**Symptom: a `/tls:<name>` command runs but the agent cannot find the tool.**

Only command files (`--mcp-name`) bake a tool name. The baked name and the
registered name disagree. Compare them:

```bash
# What the commands ask for:
grep -rho "mcp__[a-z0-9-]*__" ~/.claude/commands/tls/ | sort | uniq -c

# What the client actually has registered:
node -e "const c=require(require('os').homedir()+'/.claude.json'); console.log(Object.keys(c.mcpServers||{}))"
```

If they differ, regenerate (§6). If they match and it still fails, the client
has not been restarted since the change.

**Symptom: the installer registered a second tools server.**

The gateway's `DOWNSTREAM_MCP` names neither `tech-lead-stack` nor
`mcp-server.mjs`, so `init` cannot tell it reaches the toolbox. Point it at
`<clone>/packages/core/dist/mcp-server.mjs` (or `npx -y tech-lead-stack@2`), or
use `--mcp-name`. A `tls` entry with `TLS_SERVE=prompts` is not a second tools
server: it lists no tools.

**Symptom: `list_skills` works but `get_skills` fails on a name it listed.**

Unrelated to proxying — that is a skill-resolution problem. See
`docs/skill-readiness.md` and the `agent-surfaces.json` drift gate.

---

## 8. Related

- `docs/running-the-mcp-server.md` → "Three Ways to Run the Tech-Lead-Stack MCP"
  — Path B is this topology.
- `.env.example` → the `MCP SERVER & UPSTREAM PROXY` section.
- `packages/core/src/cli/init-plan.ts` → the rules `init` (and `install.sh`)
  follow, at the top of the file.
- `scripts/generate-ide-commands.mjs` → the `--server` flag this all feeds.
