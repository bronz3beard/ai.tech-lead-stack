# Mistral Vibe integration

[← Back to the README](../../README.md)

This integration makes the Tech-Lead Stack toolbox available to
[Mistral Vibe](https://github.com/mistralai/mistral-vibe) users in two
complementary ways:

1. **MCP server registration** — the toolbox MCP server exposes its tools
   (`get_skills`, `list_skills`, `apply_patch`, …) to the Vibe agent.
2. **Plugin slash commands** — a plugin in `plugin/` adds one slash command per
   skill (`/mistral-vibe:<skill-name>`), each a launcher that loads its skill
   through the MCP server's `get_skills` tool.

The two are independent: you can use the MCP tools without the plugin, or
install the plugin and register the MCP server separately.

## Requirements

- [Mistral Vibe](https://docs.mistral.ai/vibe/) CLI installed and authenticated.
- Node.js 26+ (the MCP server is a bundled `.mjs` file; any modern Node works).
- The Tech-Lead Stack toolbox cloned or installed via npm.

## Step 1: Register the MCP server

The MCP server is a standalone artifact at
`packages/core/dist/mcp-server.mjs` inside the toolbox checkout. Build it first:

```bash
pnpm run mcp:build
```

Then register it with Vibe. From the command line:

```bash
vibe mcp add tls --transport stdio --command node --arg /absolute/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs
```

Or in `~/.vibe/config.toml`:

```toml
[[mcp_servers]]
name = "tls"
transport = "stdio"
command = "node"
args = ["/absolute/path/to/tech-lead-stack/packages/core/dist/mcp-server.mjs"]
```

Replace the path with the absolute path to your toolbox clone. If you installed
the npm package instead of cloning, use:

```bash
vibe mcp add tls --transport stdio --command npx --arg -y --arg tech-lead-stack@latest
```

Verify the connection in a Vibe session: `/mcp` lists the server and its tools,
`/mcp tls` shows them individually. The tools appear to the agent as
`tls_<tool_name>` (for example `tls_get_skills`).

To remove the registration: `vibe mcp remove tls`, or delete the
`[[mcp_servers]]` block from `config.toml`.

## Step 2: Install the plugin (optional)

The plugin provides slash-command launchers so skills appear in Vibe's `/` menu.
It lives in this repository at `integrations/mistral-vibe/plugin/`. To install:

```bash
# User-level (available in every project):
cp -R integrations/mistral-vibe/plugin ~/.vibe/plugins/mistral-vibe

# Or project-level (only in this repo, when trusted):
cp -R integrations/mistral-vibe/plugin ./.vibe/plugins/mistral-vibe
```

Start a new Vibe session, or run `/reload-plugins`. Then `/plugins` lists
`mistral-vibe`, and each skill appears as `/mistral-vibe:<skill-name>`.

The plugin's `mcp.json` is intentionally empty: the MCP server path is
installation-specific and cannot be portable inside a plugin. Register the MCP
server as described in Step 1. If a server with the same name exists in both
`config.toml` and the plugin, Vibe disables the plugin's copy and warns you —
keeping them separate avoids that.

## How the launchers work

Each `plugin/skills/<name>/SKILL.md` is a stub, not a copy of the skill. It
tells the agent to call the MCP server's `get_skills` tool with the skill's
name, the current project's folder name, the active model and agent, and
`actorType: "USER"`, then follow what the server returns.

The launchers are generated from `.ai/agent-surfaces.json` by
`scripts/generate-plugin.mjs`:

```bash
node integrations/mistral-vibe/scripts/generate-plugin.mjs
```

The generated files are committed. After pulling upstream changes that add or
rename skills, re-run the generator and commit the result. The test
`tests/plugin.test.mjs` fails when the committed files are out of date.

## Fail-closed behaviour

A launcher never executes a skill from its own file. If the MCP server is not
connected, disconnected, or returns an error, the launcher tells the user and
stops — it does not fall back to a local copy or invent instructions. This is
enforced by the shared launcher text in every generated `SKILL.md`.

## Available commands

After installing the plugin, run `/` in Vibe to see all commands. Toolbox
skills appear as `/mistral-vibe:<skill-name>`, for example:

- `/mistral-vibe:code-review`
- `/mistral-vibe:pm-backlog-auditor`
- `/mistral-vibe:accessibility-audit`

Run `/plugins` to list installed plugins, `/mcp` to inspect MCP servers, and
`/reload-plugins` after changing plugin files.

## Troubleshooting

| Symptom | Cause | Fix |
| :------ | :---- | :-- |
| `/mistral-vibe:` commands don't appear | Plugin not installed or not reloaded | Re-copy the plugin folder, run `/reload-plugins` |
| MCP tools missing (`tls_*` not available) | Server not registered or failed to start | Check `vibe mcp list`, verify the path to `mcp-server.mjs` |
| Launcher says "no such tool is connected" | MCP server not running | Complete Step 1; check `/mcp tls` status |
| Plugin disabled with a warning | Name collision with a `config.toml` server | Remove the duplicate; keep only one registration |

## Known limitations

- Plugin support in Vibe is experimental; the format may change.
- The plugin ships slash-command launchers only. MCP tool access requires
  Step 1 regardless.
- The plugin's `mcp.json` is empty by design — register the MCP server in
  `config.toml` for a portable, installation-specific path.
- Vibe must be restarted or `/reload-plugins` run after changing plugin files.
