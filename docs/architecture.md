# Architecture

[← Back to the README](../README.md)

## 🛠 Technical Architecture: RTK & MCP Synergy

To maintain high performance and auditability, the Tech-Lead Stack uses a
dual-layered architecture:

### 1. The Human-CLI Registry (`package.json`)

The `rtk.tools` section in `package.json` acts as the **Single Source of Truth**
for tool execution.

- **The Human Side**: When you run `./.ai/rtk-run run <tool>`, the
  [rtk-run.sh](../scripts/rtk-run.sh) script looks for that key in your
  project's `package.json` first, then in the toolbox's. In a project set up
  from npm, it runs only the seven tools the package ships.
- **The Synergy**: This ensures that even if you aren't using an AI agent, you
  can run any of the stack's script tools from the terminal yourself, the same
  ones the agent runs. In a project linked from a clone, an agent must first
  have called `verify_mission_alignment` there once; until then `run` says so
  and exits 1. An entry that names a skill runs nothing: an agent loads the
  skill with `get_skills`.

### 2. The Agent-Knowledge Broker (MCP Server)

The **MCP Server** serves as the **Intelligence Layer** for your IDE.

- **Skill Discovery**: Skills are not separate MCP tools. `list_skills` lists
  the entries of `.ai/agent-surfaces.json` that belong to the [packs](packs.md)
  installed on this computer, leaving out skill traces. Each line gives the
  skill's name, modes, cost, category, pack and audience (and its one-line
  summary once the skill has one); no folder path is printed. The last line
  names the command for each pack that is not installed:
  ``More in packs: `init --design` / `--pm` / `--hr` ``. (When the index is
  missing, it lists a scan of the skill and workflow folders, without `pm-`
  entries.) `get_skills`, the one tool that loads skills by name, returns any
  requested skill's content, whichever packs are installed, plus a dependency
  graph footer when the skill is in the graph and the text of the policies it
  declares. Pass `names` (or its alias `skillNames`) to load several skills in
  request order; each name gets its own guard check and result.
- **Slash commands**: The same editor-eligible entries are MCP prompts. An
  editor that lists prompts shows them as slash commands (`/tls:<skill>` in
  Claude Code). A prompt returns the skill alone (the launcher only says to load
  it), so the agent does not load the skill again.
- **Telemetry & Metrics**: Executions via the MCP can be sent to a metrics
  server (`POST /api/events`, with an agent token) as `skill_invocation` events:
  which skill, project, agent and session, and whether you picked it as an MCP
  prompt (a slash command) or the agent loaded it with `get_skills`. Nothing is
  sent unless `TECH_LEAD_STACK_URL` and `TECH_LEAD_API_KEY` are set. An event
  that cannot be sent waits on your computer and goes out later. See
  [Usage metrics](usage-metrics.md). The LLM call runs on the agent's own
  subscription, so MCP events carry no cost.

### 3. Agent Skills vs. Dev Workflows

| Category          | Storage                                                                | Purpose                                                                                                                     |
| :---------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| **Agent Skills**  | `.ai/skills/`, `.ai/pm-skills/`, `.ai/hr-skills/`                      | **Core Brains**: High-density instructions for the AI. Some are "Internal" support logic.                                   |
| **Dev Workflows** | `.agents/workflows/`, `.agents/pm-workflows/`, `.agents/hr-workflows/` | **Launchers**: generated stubs behind each slash command that load the skill with `get_skills`; the steps are in the skill. |

## 🛠 Technical Overview: Skill Discovery & Priority

To maintain **User Sovereignty** and ensure **Context Hygiene**, the Tech-Lead
Stack does not simply read static files. Access to all skills is brokered
through the **MCP Server**, which looks a skill up in this order:

1.  **Toolbox first**: the toolbox's own skills. In a clone these are the
    sources in `.ai/skills/`, `.ai/pm-skills/` and `.ai/hr-skills/`. In the npm
    package they are one file, `.ai/skills.pack`, and no skill `.md` ships.
2.  **Project fallback**: the same folders in the client project, the nearest
    folder above the server's working directory whose `package.json` name does
    not contain `tech-lead-stack`.

A project can add skills of its own, which `get_skills` finds by name (while
`.ai/agent-surfaces.json` exists, `list_skills` does not list them), but it
cannot replace a toolbox skill of the same name. The policies (`.ai/policies`)
and the skill graph (`.ai/skills.graph.json`) do prefer the project's copy. The
guards ([`.ai/hooks`](../.ai/hooks/README.md)) are the exception: for a toolbox
skill they read the toolbox's own graph.

### Where the Toolbox's Skills Are Read From

The server holds the toolbox's skills as one list in memory,
`{ name, folder, sha256, text }` per skill, and serves every `get_skills` call
from it
([`packages/core/src/lib/skills/skill-pack.ts`](../packages/core/src/lib/skills/skill-pack.ts)).

- **npm:** the list is decoded once from `.ai/skills.pack`. Line 1 of that file
  is a plain notice, line 2 is `sha256:<hex>` of the decoded content, and the
  rest is base64 of gzip of the list. A pack that does not match its hash stops
  the server at start with one line on stderr.
- **A clone:** the same list is built from the source files on first use and
  never written to disk. Each file is re-read when its modified time changes, so
  an edit is served without a restart.

The server finds its root as the nearest folder that holds `.agents/workflows`
and either `.ai/skills` or `.ai/skills.pack`. The pack is not secrecy (the
skills are open source): it leaves the server as the only readable copy, so a
skill is loaded and counted, never read from a file.

### The Read Guard

An editor that can run a command before each tool call gets one more check:
[`packages/core/hooks/read-guard.mjs`](../packages/core/hooks/read-guard.mjs), a
single script with no dependencies. It reads the editor's description of the
call on stdin and answers "Use get_skills" when the call would hand out skill
text another way:

| What is refused                                 | How it is recognised                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A read or search of the toolbox's skill folders | The clone named in `~/.tech-lead-stack/installed.json`, folders `.ai/skills`, `.ai/pm-skills`, `.ai/hr-skills`                       |
| The pack, and older npm copies                  | Any file named `skills.pack`, in any case; any path under `node_modules/tech-lead-stack/.ai/` (also with the `@zenithfoundry` scope) |
| A copy or a fresh clone anywhere                | The first 600 bytes hold a `# tls-guard:` line                                                                                       |
| A fetch of a skill from GitHub or npm           | The repositories and packages listed in [`packages/core/hooks/toolbox-sources.json`](../packages/core/hooks/toolbox-sources.json)    |
| A shell command that does any of these          | Best effort, by the command's text: paths, `git clone`, `gh api`, `npm pack` and the like                                            |

It never refuses a project's own `.ai/skills`, and it allows everything when the
working folder is inside a toolbox repo (a `package.json` named
`tech-lead-stack-workspace` beside `.ai/skills` and `.agents/workflows`), so
maintainers can edit skills. A call it does not recognise is allowed; it is a
second check, not the only one. `read_region` applies the same path rules inside
the server
([`packages/core/src/lib/skills/skill-source-paths.ts`](../packages/core/src/lib/skills/skill-source-paths.ts));
one fixture file tests both copies. `toolbox-sources.json` is the one file to
edit when the repository or the package is renamed.

**The shell rule is a speed bump, not a wall.** A shell can name a file in more
ways than rules on a command's text can follow: a variable set earlier, a
script, an encoded path. The guard reads the command's words, follows `cd`,
`pushd` and `-C`, refuses a skill folder named through a variable or a wildcard,
and refuses the tools that read whole folders (`grep`, `find`, `tar`, `cp` and
the like) when they point at the install. An agent that sets out to get round it
still can. The other layers do the real work: the npm package holds only the
pack, a linked project holds no skill files, every skill file in a clone starts
with the guard lines, and the [skill-loading eval](skill-loading-eval.md) checks
what agents really do.

Editors run the guard from a fixed place, `~/.tech-lead-stack/hooks/`, so an
upgrade that moves the package does not break their settings. The server's
refresh at start copies the two files there when they differ from the running
release
([`packages/core/src/install/guard-home.mjs`](../packages/core/src/install/guard-home.mjs)).

### Why Go Through the MCP?

- **Customization**: Teams can add project-only skills without modifying the
  global repository.
- **Auditability**: Every skill retrieval is sent as a usage event (when usage
  metrics are on) to track which model, agent, and project are executing
  specific logic, and whether a person or an agent started it.
- **Cost Control**: The server captures and reports the "Budgeted Cost" of each
  skill to prevent uncontrolled LLM spend.

### Priority Logic Snippet:

```typescript
// packages/core/src/lib/skills/fs-service.ts — readSkill(safeName, type)
const searchDirs = [
  repoDir, // the toolbox's .ai/skills (or .agents/workflows)
  repoPmDir,
  repoHrDir,
  ...(localDir ? [localDir, localPmDir!, localHrDir!] : []), // client project
];
for (const dir of searchDirs) {
  // Returns the first file found: the toolbox copy wins.
}
```
