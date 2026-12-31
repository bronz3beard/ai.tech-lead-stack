# Claude

Everything that exists only for Claude is in this folder. The toolbox itself
stays agent-agnostic, and none of this folder is in the npm package. An add-on
for another app gets its own folder beside this one.

```text
extension/   the one-file Claude Desktop download (.mcpb)
plugin/      the Claude plugin: the commands in the / menu (committed)
scripts/     writes plugin/skills and zips the plugin
tests/       run with the repository's script tests
```

Outside it: the `desktop-extension` job in `.github/workflows/ci.yml` and the
build and upload steps in `release.yml`, because GitHub reads workflows only
from there.

## How a person gets it

```mermaid
flowchart LR
  release["A release"]
  file["tech-lead-stack.mcpb<br/>the server and a settings screen"]
  zip["tls.zip<br/>the commands in the / menu"]
  app["Claude Desktop"]
  server["Server inside<br/>the extension"]

  release -->|"builds and attaches"| file
  release -->|"builds and attaches"| zip
  file -->|"double-click"| app
  zip -.->|"upload under Plugins<br/>(optional)"| app
  app -->|"a command or a plain request<br/>calls get_skills"| server
  classDef coreNode fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
  classDef extNode fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
  class server,app coreNode
  class release,file,zip extNode
```

Claude Code is not covered by these two files: set it up with `init`, which
gives it the server and the same commands. The plugin holds no server, so on its
own it only says that the toolbox is not connected.

## Extension

The server from the npm package plus a settings screen. From the repository
root:

```bash
pnpm run mcp:build
node integrations/claude/extension/build.mjs
node integrations/claude/extension/smoke.mjs .tmp/tech-lead-stack.mcpb
```

## Plugin

`plugin/skills` is generated from the skill index. After adding, renaming or
removing a recruiting, product or design skill, run the first command and commit
the result. The second makes the file for Claude's "Upload plugin".

```bash
node integrations/claude/scripts/generate-plugin.mjs
node integrations/claude/scripts/generate-plugin.mjs --zip .tmp/tls.zip
```

The plugin has no code and no server. It needs the extension.
