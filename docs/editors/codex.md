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
`Codex: hooks only; add its MCP entry by hand (docs/editors/codex.md)`, and,
after asking, adds the read guard: one `PreToolUse` hook for `Bash` in
`~/.codex/hooks.json`. Your other hooks there are left alone and the file as it
was is kept as `hooks.json.bak`. `doctor` lists Codex the same way, and
`uninstall --apply` removes only what `init` added.

Codex asks you to trust a new hook the first time it would run. Until you do,
the guard is not active. Codex hooks see shell commands only, so the guard
checks what a command names (`cat`, `git clone`, a download of the toolbox
package), not Codex's other tools.

## Step 3: Use a skill

Ask for a skill by name ("load the code-review skill") and the agent fetches it
with `get_skills`. Codex has no slash-command files from the toolbox, so a skill
the agent fetches is recorded as started by an agent.
