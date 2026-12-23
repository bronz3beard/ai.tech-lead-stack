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

## The read guard

`init --ide gemini` also adds one `BeforeTool` hook to
`~/.gemini/settings.json`, after showing it and asking. It runs before Gemini
CLI reads a file, runs a shell command or calls an MCP tool, and refuses a read
of a skill file of the installed toolbox, so a skill is always loaded with
`get_skills`. Your other settings and hooks are left alone, the file as it was
is kept as `settings.json.bak`, and `uninstall --apply` takes the hook out
again.

Not tested on a real Gemini CLI yet: the hook's event name, its tool names and
its answers are written from notes on Gemini CLI's hook format, not from a
session. If Gemini CLI reports a problem with the hook, take it out with
`uninstall --apply` and open an issue.

Remove it with `lead-clean --global --apply`.
