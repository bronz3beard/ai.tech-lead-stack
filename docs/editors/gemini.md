# Gemini CLI & Gemini Desktop Setup

[← Back to the README](../../README.md)

Both read the same config file, so one install covers them.

```bash
~/tech-lead-stack/install.sh --link . --ide gemini
```

This merges an `mcpServers` entry into `~/.gemini/settings.json` and leaves your
existing authentication block untouched. No command files are written: ask for a
skill and the agent fetches it with `get_skills`. The MCP server also serves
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
CLI reads a file, searches or lists a folder, fetches a web page, runs a shell
command or calls an MCP tool, and refuses a read of a skill file of the
installed toolbox, so a skill is always loaded with `get_skills`. Your other
settings and hooks are left alone, the file as it was is kept as
`settings.json.bak`, and `uninstall --apply` takes the hook out again.

Not tested on a real Gemini CLI yet. Everything below is from Gemini CLI's own
documentation (its hooks reference and its tools reference, read in December
2026), and none of it is confirmed in a session:

- the event, `BeforeTool`, and the answers (`decision: "deny"` with a reason);
- the tool names the hook is set for: `read_file`, `read_many_files`, `glob`,
  `grep_search` (older name `search_file_content`), `list_directory`,
  `web_fetch`, `run_shell_command`, and `mcp_…` for other servers' tools;
- the hook's time limit, written in milliseconds as the reference says (`30000`,
  half a minute);
- whether hooks must be switched on. The hooks reference names no setting for
  that. If the guard never refuses anything, look in Gemini CLI's hooks
  documentation for your version before you rely on it.

If Gemini CLI reports a problem with the hook, take it out with
`uninstall --apply` and open an issue.

Remove it with `lead-clean --global --apply`.
