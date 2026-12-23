# Cline Setup

[← Back to the README](../../README.md)

Cline gets no command files: skills arrive through the `get_skills` tool once
the server is registered, and are recorded as started by an agent. The server
also serves every skill as an MCP prompt; if your Cline version lists MCP
prompts, you can pick them there (not tested here).

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
~/tech-lead-stack/install.sh --link . --ide cline
```

The installer writes to Cline's settings inside VS Code's global storage:

```text
macOS: ~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json
Linux: ~/.config/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json
```

It also checks `Code - Insiders`, `VSCodium` and `Cursor`, so a Cline install in
any of those is configured too. Reload the window afterwards, then ask the agent
to call `get_skills` with the skill you want. Cline also reads the root
`AGENTS.md` that the project link creates, so it picks up the conventions
automatically.

Running Cline on a local model? Read
[Local harnesses](../local-model-fit.md#local-harnesses) first.

Remove it with `lead-clean --global --apply`.
