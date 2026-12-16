# Architecture

[← Back to the README](../README.md)

## 🛠 Technical Architecture: RTK & MCP Synergy

To maintain high performance and auditability, the Tech-Lead Stack uses a
dual-layered architecture:

### 1. The Human-CLI Registry (`package.json`)

The `rtk.tools` section in `package.json` acts as the **Single Source of Truth**
for tool execution.

- **The Human Side**: When you run `rtk run <tool>`, the
  [rtk-run.sh](../scripts/rtk-run.sh) script specifically looks for that key in
  your local (or linked) `package.json`.
- **The Synergy**: This ensures that even if you aren't using an AI agent, you
  can manually audit or trigger any skill logic via the terminal. It guarantees
  that the Agent and the Human are always working from the same operational
  registry.

### 2. The Agent-Knowledge Broker (MCP Server)

The **MCP Server** serves as the **Intelligence Layer** for your IDE.

- **Skill Discovery**: Skills are not separate MCP tools. `list_skills` lists
  the entries of `.ai/agent-surfaces.json` (or a scan of the skill and workflow
  folders when that index is missing), leaving out `pm-` entries and skill
  traces. `get_skill`/`get_skills` return a skill's content, plus a dependency
  graph footer when the skill is in the graph and the text of the policies it
  declares.
- **Slash commands**: The same editor-eligible entries are MCP prompts. An
  editor that lists prompts shows them as slash commands (`/tls:<skill>` in
  Claude Code). A prompt returns the workflow's steps and the skill in one
  message, so the agent does not load the skill again.
- **Telemetry & Metrics**: Executions via the MCP are sent to the dashboard
  (`POST /api/events`, with an agent token), which stores them in Postgres
  (`AnalyticsEvent`) as `skill_invocation` events: which skill, project, agent
  and session. The dashboard stamps the user, the actor (`AGENT`) and who
  started the work: a skill picked as an MCP prompt (a slash command) is `user`,
  one loaded with `get_skills` is `agent`. Nothing is recorded unless
  `TECH_LEAD_STACK_URL` and `TECH_LEAD_API_KEY` are set. The LLM call runs on
  the agent's own subscription, so MCP events carry no cost.

### 3. Agent Skills vs. Dev Workflows

| Category          | Storage              | Purpose                                                                                                                       |
| :---------------- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **Agent Skills**  | `.ai/skills/`        | **Core Brains**: High-density instructions for the AI. Some are "Internal" support logic.                                     |
| **Dev Workflows** | `.agents/workflows/` | **User Orchestrations**: the steps behind each slash command (MCP prompts, Antigravity workflows) or manual starting prompts. |

## 🛠 Technical Overview: Skill Discovery & Priority

To maintain **User Sovereignty** and ensure **Context Hygiene**, the Tech-Lead
Stack does not simply read static files. Access to all skills is brokered
through the **MCP Server**, which looks a skill up in this order:

1.  **Toolbox first**: `.ai/skills/`, `.ai/pm-skills/` and `.ai/hr-skills/` in
    the `tech-lead-stack` checkout.
2.  **Project fallback**: the same folders in the client project, the nearest
    folder above the server's working directory whose `package.json` name does
    not contain `tech-lead-stack`.

A project can add skills of its own, which `get_skill` finds by name (while
`.ai/agent-surfaces.json` exists, `list_skills` does not list them), but it
cannot replace a toolbox skill of the same name. The policies (`.ai/policies`)
and the skill graph (`.ai/skills.graph.json`) do prefer the project's copy.

### Why Go Through the MCP?

- **Customization**: Teams can add project-only skills without modifying the
  global repository.
- **Auditability**: Every skill retrieval is recorded as an `AnalyticsEvent`
  (when usage metrics are on) to track which model, agent, and project are
  executing specific logic, and whether a person or an agent started it.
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
