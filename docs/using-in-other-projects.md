# How to use in any project

[← Back to the README](../README.md)

## 3. Usage Options

### Option A: An agent without the MCP server

A skill is loaded with the MCP tool `get_skills`, which also records its use.
Its file is never read directly: `read_region` and the editor read guard refuse
a skill file, and `./.ai/rtk-run run` with the name of a skill, such as
`security-audit`, answers with the skill to load and prints no text. If your
agent has no connection to the MCP server, connect it first
([running the MCP server](running-the-mcp-server.md)). A chat that cannot
connect the server cannot run the skills, and pointing it at the skill files
does not work: the skills tell an agent to stop when the server is missing.

### Option B: The project link (Antigravity, Claude Code, Cline, Continue, Cursor, Gemini)

`install.sh --link` links `AGENTS.md`, the stack tools (`.ai/rtk-run`), the
rules (`.ai/policies`, `.ai/hooks`) and the command stubs (`.agents`) into your
project, never the skill files. Prompt the agent in your workspace:

"Read AGENTS.md, then load the planning-expert skill with get_skills for this
ticket."

**Cursor:** use `install.sh --link . --ide cursor` (or the `lead-init-cursor`
alias from the [README](../README.md)) so the same commands appear under your
user **`~/.cursor/skills/`** as small stubs that load the skill from the server.
Your app repository does not get a `.cursor/` folder from this step. Invoke
skills from Cursor’s skills UI (or the slash menu) like Antigravity workflows.

**Continue:** use `install.sh --link . --ide continue` (or the
`lead-init-continue` alias from the [README](../README.md)). This globally
configures `~/.continue/config.yaml` to include the toolbox's MCP server, named
`tls`, and exposes the stack's workflows as Continue slash commands. Note: OSS
Continue is frozen at v2.0.0 (Cursor acquisition). For a maintained local-first
alternative, consider Cline.
