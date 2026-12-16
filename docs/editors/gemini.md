# Gemini CLI & Gemini Desktop Setup

[← Back to the README](../../README.md)

Both read the same config file, so one install covers them.

```bash
~/tech-lead-stack/install.sh --link . --ide gemini
```

This merges an `mcpServers` entry into `~/.gemini/settings.json` and leaves your
existing authentication block untouched. No command files are written: ask for a
skill and the agent fetches it with `get_skill`. The MCP server also serves
every skill as an MCP prompt, and Gemini CLI should list those as `/<skill>`
commands (not tested here). A skill you pick that way is recorded as started by
you; one the agent fetches, as started by an agent.

> [!NOTE] Antigravity is a separate product from Gemini CLI. It stores its state
> as protobuf under `~/.gemini/antigravity/`, not JSON, so the installer cannot
> configure or clean it. Register its workflows through Agent Manager by hand,
> as described in [Antigravity Setup](antigravity.md).

Remove it with `lead-clean --global --apply`.
