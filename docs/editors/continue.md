# Continue Setup

[← Back to the README](../../README.md)

Continue support requires your Continue extension to have the MCP server
installed and the commands bound.

> [!NOTE] Continue's OSS release is frozen at v2.0.0 (following the Cursor
> acquisition). The installer targets this frozen schema. For a maintained,
> local-first alternative, we recommend using Cline.

## Step 1: Clone the Repository

Clone the `tech-lead-stack` repository to a permanent location on your machine.

```bash
git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack
```

## Step 2: Run the Installer with Continue Flag

From your project's folder, run the installer with the `--ide continue` flag.
The installer merges the setup globally into `~/.continue/config.yaml` to make
MCP and slash commands available across all projects.

```bash
~/tech-lead-stack/install.sh --link . --ide continue
```

## Step 3: Verify the Global Config

The installer safely merges a server named `tls` into the `mcpServers` list in
your global `~/.continue/config.yaml` and links the launchers of your packs into
`~/.continue/prompts/` as `.prompt` files. A prompt file of your own with the
same name is left alone.

`tech-lead-stack init` copies the launchers of your [packs](../packs.md): the
Developer pack, plus the design, product manager and recruiting launchers once
you add those packs (`init --design`, `--pm`, `--hr`). Each prompt's description
is the command's menu line, `<category> · <summary>`.

You can verify this by checking your config and the prompts folder:

```bash
cat ~/.continue/config.yaml
ls -la ~/.continue/prompts/
```

## Step 4: Invoke Workflows

Open Continue in VS Code. You can now use the `/` command prefix in the chat to
see the newly imported workflows (e.g. `/plan-quick`). By putting the IDE agent
in "Agent" mode, it will have access to the Stack's MCP tools to execute
commands like `get_skills` natively!

The MCP server also serves every skill as an MCP prompt, and Continue may list
those as slash commands too, next to the copied workflows (not tested here). A
copied workflow is a short stub that loads its skill with `get_skills`, recorded
as started by an agent; an MCP prompt you pick is recorded as started by you.

Running Continue on a local model? Read
[Local harnesses](../local-model-fit.md#local-harnesses) first.
