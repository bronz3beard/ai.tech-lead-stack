# How to use in any project

[← Back to the README](../README.md)

## 3. Usage Options

### Option A: A chat with no MCP server

An agent uses a skill only by loading it through the toolbox's MCP server (the
`get_skills` tool); that is also how its use is counted. A chat that cannot
connect the server cannot run the skills, and pointing it at the skill files
does not work: the skills tell an agent to stop when the server is missing.

### Option B: The project link (Antigravity, Claude Code, Cline, Continue, Cursor, Gemini)

`install.sh --link` links `AGENTS.md`, the stack tools (`.ai/rtk-run`), the
rules (`.ai/policies`, `.ai/hooks`) and the command stubs (`.agents`) into your
project, never the skill files. Prompt the agent in your workspace:

"Read AGENTS.md, then load the planning-expert skill with get_skills for this
ticket."

**Cursor:** use `install.sh --link . --ide cursor` (or the `lead-init-cursor`
alias from the [README](../README.md)) so the same skills appear under your user
**`~/.cursor/skills/`** as symlinks into this repo. Your app repository does not
get a `.cursor/` folder from this step. Invoke skills from Cursor’s skills UI
(or the slash menu) like Antigravity workflows.

**Continue:** use `install.sh --link . --ide continue` (or the
`lead-init-continue` alias from the [README](../README.md)). This globally
configures `~/.continue/config.yaml` to include the `tech-lead-stack` MCP server
and exposes the stack's workflows as Continue slash commands. Note: OSS Continue
is frozen at v2.0.0 (Cursor acquisition). For a maintained local-first
alternative, consider Cline.
