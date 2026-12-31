# Antigravity Setup

[← Back to the README](../../README.md)

Antigravity is a **hooks-only** editor for the toolbox: `init --ide antigravity`
knows its name and sets up its read guard (a hook that stops an agent reading a
skill from a file instead of loading it with `get_skills`), but it does not
write Antigravity's MCP entry or its global workflows. Those are set up by hand,
as below. (Run in a project, `init` also copies the workflow files into that
project's `.agents` folder.) `doctor` lists it as
`Antigravity: hooks only; its MCP entry is added by hand`.

No terminal? [Easy setup](../easy-setup.md#antigravity) has short steps that add
the server through the app's own settings.

## The read guard

`init --ide antigravity` adds one hook named `tls-read-guard` to
`~/.gemini/config/hooks.json`, after showing it and asking. The Antigravity app,
the IDE and the `agy` command all read that file. The hook runs before a file
read, a search or a listing of a folder, a fetch of a web page, a shell command
and a call of an MCP tool, and refuses a read of a skill file of the installed
toolbox. Your other hooks are left alone, the file as it was is kept as
`hooks.json.bak`, and `uninstall --apply` takes the hook out again.

Antigravity lets a call through when a hook fails to run, so the guard can never
block the editor; it also does nothing once its `node` is removed, which
`doctor` reports.

Not confirmed yet, by any recorded session:

- from Antigravity's hooks documentation: the tool names `read_file`,
  `run_command`, `call_mcp_tool`, `read_resource` and `mcp_<server>_<tool>`, and
  the time limit in seconds;
- not in that documentation: the tool names `view_file`, `grep_search`,
  `find_by_name`, `list_dir` and `read_url_content`. The hook is set for them in
  case Antigravity sends them; if it does not, they do nothing.

The guard does not rely on a tool's argument names: it checks every text value
of a call.

## Step 1: Clone the Repository

Open your terminal and clone the `tech-lead-stack` repository to a permanent
location on your machine.

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
```

## Step 2: Run the Installer

From your project's folder, run the [`install.sh`](../../install.sh) script to
set up dependencies and link the stack to your current working directory.

```bash
~/tech-lead-stack/install.sh --link .
```

_Note: This will also output a JSON snippet for MCP configuration. Keep this
handy for Step 6._

**Updating an Existing Installation:** If you already use the `tech-lead-stack`
in your projects and are pulling the latest updates, you don't need to re-run
`install.sh` in every project. Just run the following in the `tech-lead-stack`
root directory to update the MCP server bundle:

```bash
pnpm install
pnpm run mcp:build
```

## Step 3: Access Antigravity Customizations

Open the **Agent** panel in Antigravity. Click the **"Open Agent Manager"**
button at the top to find the **Customizations** menu.

## Step 4: Navigate to Workflows

In the Customizations panel, select the **Workflows** tab.

## Step 5: Register Global Workflows

To make workflows available across all projects:

1. Click the **+ Global** button.
2. Open any workflow file from `.agents/workflows/` in your IDE (e.g.,
   `audit-tech-debt.md`).
3. Copy the entire content of the markdown file.
4. Paste it into the Antigravity workflow editor.
5. Give it a name (e.g., `audit-tech-debt`). You can optionally add a suffix
   like `-tls` if you want to distinguish them.
6. Repeat for other workflows you wish to use globally.

## Step 6: Configure the MCP Server

Antigravity requires the MCP server to execute tools (like `rtk`).

1. Go to **Settings** (Gear icon) -> **MCP**.
2. Add a new MCP server named `tls`.
3. Use the following configuration (replacing `/path/to/tech-lead-stack` with
   your actual absolute path):

```json
{
  "mcpServers": {
    "tls": {
      "command": "npm",
      "args": [
        "--prefix",
        "/path/to/tech-lead-stack",
        "--silent",
        "run",
        "mcp:start"
      ]
    }
  }
}
```

## Step 7: Usage

You can now invoke these workflows in the Agent chat by typing `/` followed by
the workflow name. Each one loads its skill with `get_skills`, so usage events
record it as started by an agent (unverified when the workflow declares that you
started it): Antigravity does not document MCP prompts, so a command you pick
cannot be told apart from one the agent picks.

Each workflow file is a short stub that `npm run generate:registry` writes; the
steps are in the skill. `.agents/workflows/clean-code-audit.md` reads:

```text
---
name: clean-code-audit
description: Clean Code Audit
modes:
  - write
---

Load the skill `clean-code` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "clean-code", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
```
