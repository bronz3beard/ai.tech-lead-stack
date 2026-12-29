# Cursor Setup

[← Back to the README](../../README.md)

## Step 1: Clone the Repository

Open your terminal and clone the `tech-lead-stack` repository to a permanent
location on your machine.

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
```

## Step 2: Run the Installer with Cursor Flag

From your project's folder, run the [`install.sh`](../../install.sh) script to
set up dependencies and link the stack to your current working directory.

```bash
~/tech-lead-stack/install.sh --link . --ide cursor
```

_Note: This will also output a JSON snippet for MCP configuration. Keep this
handy for Step 4._

## Step 3: Verify the Skills

The [`install.sh`](../../install.sh) script writes one small file per command
into your global `~/.cursor/skills/` directory. You can verify this by running:

```bash
ls -la ~/.cursor/skills/
```

You should see one folder per command (`ask`, `code-review`, …), each with a
`SKILL.md`. That file is a short stub: it tells the agent to load the skill from
the MCP server with `get_skills`. It holds no skill text, so the skill always
comes from the server and its use is recorded. Running `install.sh` again
replaces the links to skill files that older versions made.

`tech-lead-stack init` writes the stubs of your [packs](../packs.md): the
Developer pack, and the commands of each pack you add with `init --design`,
`--pm` or `--hr`. Each stub's description is the command's menu line,
`<category> · <summary>`.

**How your usage is recorded.** Cursor reads these files itself, and the agent
then loads the skill with `get_skills`, so usage events record it as started by
an agent (unverified when the workflow declares that you started it). Cursor
does not list MCP prompts in its slash menu, so a skill you pick here cannot be
told apart from one the agent picks.

### The read guard

A skill reaches the agent through the MCP server, never by reading its file.
`init` therefore adds two entries to `~/.cursor/hooks.json`, after showing them
and asking: a `preToolUse` hook for `Read`, and a `beforeShellExecution` hook.
`install.sh --ide cursor` does not run `init`, so after it run
`node ~/tech-lead-stack/packages/core/dist/mcp-server.mjs init --ide cursor --no-project`
to add them. Both run `~/.tech-lead-stack/hooks/read-guard.mjs`, which refuses a
read of a skill file of the installed toolbox and allows everything else. Your
own hooks in that file are left alone, the file as it was is kept as
`hooks.json.bak`, and `uninstall --apply` takes out exactly these two entries.

Both entries are set to block when the hook cannot run (`failClosed`), because a
guard that fails open guards nothing. `init` writes them only after one test
call of the guard passed. If the `node` they run with is later removed, Cursor
blocks every file read and shell command until you run `init` again; `doctor`
names this problem and the command that fixes it.

Not confirmed yet: whether the Cursor CLI reads `hooks.json` as the app does.
Until it is, treat the CLI as unguarded.

The `preToolUse` hook is set for `Read` only. We found no list of other tool
names in Cursor's hooks documentation to set it for, so a search of a folder by
Cursor's own tools does not reach the guard. Shell commands do, through
`beforeShellExecution`.

## Step 4: Configure the MCP Server in Cursor

Cursor requires the MCP server to execute tools (like `rtk`).
`install.sh --ide cursor` already registers it in `~/.cursor/mcp.json`. Check
that it is listed under **MCP**; add it by hand as below only if it is missing.

1. Open **Cursor Settings** (Gear icon) -> **Cursor Settings**.
2. Select **MCP** from the sidebar.
3. Click **+ Add New MCP Server**.
4. Name the server `tls`.
5. Set the **Type** to `command`.
6. Use the following configuration (replacing `/path/to/tech-lead-stack` with
   your actual absolute path):

```json
{
  "command": "npm",
  "args": [
    "--prefix",
    "/path/to/tech-lead-stack",
    "--silent",
    "run",
    "mcp:start"
  ]
}
```

## Step 5: Usage

You can now invoke these skills in the Cursor chat by typing `@` followed by the
command name (e.g., `@plan`). Cursor will suggest the skill from the list of
available global skills.
