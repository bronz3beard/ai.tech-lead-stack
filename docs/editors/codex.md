# Codex Setup

[← Back to the README](../../README.md)

Codex is a **hooks-only** editor for the toolbox: `init` knows its name and sets
up its read guard (a hook that stops an agent reading a skill from a file
instead of loading it with `get_skills`), but it does not write Codex's MCP
entry. You add that once by hand.

## Step 1: Add the MCP server

```bash
codex mcp add tls -- npx -y tech-lead-stack
```

From a clone, start the built server instead:

```bash
codex mcp add tls -- node ~/tech-lead-stack/packages/core/dist/mcp-server.mjs
```

Codex keeps the entry in `~/.codex/config.toml`. `codex mcp list` shows it.

## Step 2: Run `init` for the hooks

```bash
npx -y tech-lead-stack@latest init --ide codex
```

`init` plans no MCP change for Codex. It prints one line,
`Codex: hooks only; add its MCP entry by hand (docs/editors/codex.md)`, and adds
the read guard when one is available for Codex. `doctor` lists Codex the same
way, and `uninstall --apply` removes only what `init` added.

## Step 3: Use a skill

Ask for a skill by name ("load the code-review skill") and the agent fetches it
with `get_skills`. Codex has no slash-command files from the toolbox, so a skill
the agent fetches is recorded as started by an agent.
