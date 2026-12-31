# Running the MCP server

[← Back to the README](../README.md)

## Three Ways to Run the Tech-Lead-Stack MCP

The MCP server is built as a **standalone artifact** (`dist/mcp-server.mjs`),
which is why it can be reached in more than one way. There are three paths. Two
of them — **Direct** and **[`install.sh`](../install.sh)** — reach the _same_
MCP server (install.sh just automates the setup); the **gateway** path puts a
gateway _in front_ of it.

**Prerequisite for every path:** build the artifact once.

```bash
pnpm run mcp:build   # bundles packages/core/src/cli/main.ts into packages/core/dist/mcp-server.mjs; dist/mcp-server.mjs loads it
```

(`install.sh` runs this for you — see Path C.)

---

**Path A — Direct MCP** Point your IDE's MCP config straight at the stack's
`mcp:start`:

```json
{
  "mcpServers": {
    "tls": {
      "command": "npm",
      "args": [
        "--prefix",
        "/path/to/tech-lead-stack",
        "--silent",
        "run",
        "mcp:start"
      ]
    }
  }
}
```

Best when: you use one IDE you configure by hand, working against the stack's
own repo. The server automatically falls back to the stack's own skills, so
nothing else is required. Name the entry `tls`: the server also serves every
skill as an MCP prompt, and Claude Code lists them after the entry's name, as
`/tls:<skill> (MCP)`.

**What the server serves.** `TLS_SERVE` in the entry's `env` picks it: unset or
`all` serves the tools and the prompts; `prompts` serves only the prompts (for
an entry beside a gateway that serves the tools, see
[docs/mcp-proxy-setup.md](mcp-proxy-setup.md#slash-commands-beside-a-gateway)).
Any other value stops the server.

**When the server stops.** It exits within 2 seconds after the editor or gateway
closes its input or sends SIGTERM, also with work in progress. Running calls,
background runs and index builds are stopped. A reflexion run can be resumed
from its last saved step, an index build goes on at the next `code_search`, and
a usage event that was not sent yet is on disk and goes out with a later one.

---

**Path B — Through a gateway** Instead of pointing your IDE at the stack
directly, give your gateway the entry that `tech-lead-stack mcp-entry` prints,
the way the gateway's own guide says, then run `init --behind-gateway`. The
gateway becomes the front door and forwards tool calls _downstream_ to the
tech-lead-stack MCP. The toolbox never edits the gateway's settings.

Best when: you want a gateway's layer in front of the stack — small-language-
model / model routing, request filtering, or aggregating several MCP servers
behind a single endpoint — rather than talking to the stack in isolation. The
gateway's own configuration lives in its own docs. (The stack is consumable by
other tools the same way, because it is just a standalone artifact.) Any proxy
that spawns or forwards to `dist/mcp-server.mjs` produces this same topology;
only the registered name differs.

> **One consequence worth knowing before you set this up.** Behind a proxy, your
> client never sees the toolbox's own server for tools. The gateway is what is
> registered, and this stack's tools are re-exported under _its_ name — so the
> agent calls `mcp__my-gate__get_skills` (for a gateway named `my-gate`), not
> `mcp__tls__get_skills`. Generated slash command files
> (`install.sh --mcp-name`) name that tool explicitly, so they have to agree
> with it. A gateway that forwards only tools does not pass on the skills as MCP
> prompts, so `init --behind-gateway` adds a prompts-only `tls` entry beside it
> for the slash commands instead. Full detail:
> **[docs/mcp-proxy-setup.md](mcp-proxy-setup.md)**.

---

**Path C — `install.sh` (turnkey setup of Path A + the full dev experience)**
Run `install.sh` if you want any of the following. It builds the artifact for
you and then wires the direct MCP config, so it is the automated form of Path A
plus extras:

1. **The toolbox in other repos** — symlinks `.ai/rtk-run`, `.ai/policies`,
   `.ai/hooks`, `.agents` and `AGENTS.md` (which points at `.ai/agents.md`) into
   the target repo, never a skill folder. Crucial for non-MCP agents (Copilot,
   Jules, simple rules-readers); also copies in the PR template, unless the
   project has its own.
2. **Terminal CLI** — installs the `rtk` CLI, wires your shell alias, checks
   `gh` auth.
3. **Multi-IDE setup** — zero-touch MCP registration for Claude Code, Cursor,
   Continue, Cline, Gemini and Claude Desktop (as `tls`). Claude Code gets its
   slash commands from the server as MCP prompts, with no files. Cursor gets one
   small stub file per skill, which tells the agent to load it with
   `get_skills`, and Continue gets prompt symlinks.
4. **First-time build** — runs `mcp:build` automatically.

---

**How they relate**

- Path A and Path C both give you the **direct** MCP server; Path C is just the
  turnkey installer (build + config + CLI + cross-repo context) for it.
- Path B is the only one that changes the **topology**: the gateway sits in
  front and the stack's MCP runs downstream of it.

> **Bottom line:** Talking to the stack in one IDE against this repo → **Path
> A**. Want the terminal tools, the PR template, multi-IDE support, or context
> files in other repos → **Path C** (`install.sh`). Want a gateway in front for
> routing/filtering/aggregation → **Path B** (a gateway). All three run the same
> built artifact underneath.

## Claude Desktop extension

Claude Desktop can install the server from one file, with nothing else on the
computer: [Easy setup](easy-setup.md). The app runs it on its own Node.js, so
the Node.js 26 rule for the npm package does not apply to the extension; CI runs
the built file on Node 20, 22 and 24, on Linux, macOS and Windows. Its settings
screen becomes the server's environment (`TLS_PACKS`, `TLS_USAGE_LOG`,
`TECH_LEAD_STACK_URL`, `TECH_LEAD_API_KEY`). An extension and an `init` entry
for Claude Desktop would list every tool twice: use one.

Each release also has `tls.zip`, a plugin that adds the recruiting, product and
design commands to the `/` menu (Plugins, Add, Upload plugin). Its commands only
load skills through the extension, so install that first. A plugin added to a
claude.ai account also appears in Claude Code, where `init` already gives the
same commands: switch the plugin off there.

Both are built from [integrations/claude](../integrations/claude/README.md).

## 🔌 Consuming the MCP server

The MCP server logic is built as a standalone artifact that can be consumed by
other tools (e.g., a gateway, with the entry `tech-lead-stack mcp-entry`
prints). To build it, run:

```bash
pnpm run mcp:build
```

This bundles [`packages/core/src/cli/main.ts`](../packages/core/src/cli/main.ts)
(the MCP server plus CLI commands such as `init`, `doctor`, `uninstall` and
`continuity`) into
[`packages/core/dist/mcp-server.mjs`](../packages/core/dist/mcp-server.mjs); the
root `dist/mcp-server.mjs` is a one-line loader for it. It also builds
[`packages/core/dist/eval-harness.mjs`](../packages/core/dist/eval-harness.mjs),
the program of the `eval-harness` skill, which the npm package ships.

**Where it reads skills from.** Started from a clone, the server reads the skill
sources under `.ai/` and serves an edit without a restart. The npm package
carries no skill file:
[`scripts/stage-npm-package.mjs`](../scripts/stage-npm-package.mjs) packs them
into one file, `.ai/skills.pack`, which only the server decodes, in memory.
Editors that support it also run the read guard
([`packages/core/hooks/read-guard.mjs`](../packages/core/hooks/read-guard.mjs)),
which refuses a direct read of a skill and answers "Use get_skills". See
[Where the toolbox's skills are read from](architecture.md#where-the-toolboxs-skills-are-read-from).
