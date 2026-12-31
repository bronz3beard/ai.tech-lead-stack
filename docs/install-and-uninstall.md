# Install, Link & Uninstall

[← Back to the README](../README.md)

One reference for every platform. The per-editor sections below go deeper; this
is the part that applies to all of them.

## The two halves of an install

[`install.sh`](../install.sh) writes to two places, and they have different
lifetimes:

| Half             | Where                                                                                                                                                                | Lifetime                                    | Removed by                    |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------ | :---------------------------- |
| **Project link** | Inside the repo you point at: `.ai/rtk-run`, `.ai/policies`, `.ai/hooks`, `.agents`, `AGENTS.md` symlinks, the copied PR template, and an older install's `rtk.json` | Per project                                 | `lead-clean` (default)        |
| **Editor setup** | Your home directory: MCP registrations, generated slash commands, Cursor skill stubs, linked Continue prompts, shell alias                                           | Per machine, shared by every linked project | `lead-clean --global --apply` |

When you do not pass `--mcp-name`, `install.sh` runs `tech-lead-stack init` for
Claude Code, which also adds the read guard (below) to Claude Code's
`settings.json`. `lead-clean` does not remove it: run
`node <clone>/packages/core/dist/mcp-server.mjs uninstall --apply` for that.

This split is why cleanup is project-only by default. One editor setup serves
every project you link, so unlinking one project must never unregister the rest.

The installer also runs `rtk init` in the project, which writes `.rtk/` and adds
RTK's instructions to `CLAUDE.md`. `lead-clean` leaves both: delete them by hand
if you no longer want them.

## Symlinking is optional

The project link uses symlinks so a `git pull` in the stack updates every linked
project at once. You can skip it entirely:

```bash
./install.sh --link . --ide claude-code --ide-only   # editor setup only, no project files
```

Use `--ide-only` when you only want the skills available in your editor, when
adding an editor to a project you linked previously, or when you cannot write
into the target repo. Nothing is created inside the project.

If your project already has its own `AGENTS.md`, a file or a link of yours, the
installer leaves it alone. The same holds for the pull request template: the
project's own is kept, and the install report gives the command to take the
toolbox's. An editor config that is not valid JSON (one with comments, for
example) is left as it is, and the report says how to continue.

When it links a project (every mode but `--ide-only`), it links only what runs
from the project: `.ai/rtk-run`, `.ai/policies`, `.ai/hooks` and `.agents`. It
never links a skill folder, because an agent loads skills only through the MCP
server. Your own files in `.ai`, your own `.ai/skills` included, are left alone.
A link of the whole `.ai` folder from an earlier install of this clone is
replaced. If one of those names (or `.ai`) is a link to anywhere else, or one of
the four is already a real folder or file in the project (npm `init`'s files, or
your own), the installer stops before changing anything, names it, and asks you
to move it away or remove it. Linking over a real folder would nest the link
inside it (`.agents/.agents`); over a file, it would delete the file.

The target folder must already exist. A path that does not (a typo, for example)
stops the installer with `Target folder does not exist` before it changes
anything. It must be a project, not a toolbox clone: the installer refuses a
clone (`--ide-only` works from anywhere). Linking a project needs
[pnpm](https://pnpm.io/installation), whatever the project itself uses.

## Running stack tools: `./.ai/rtk-run`

Skills and workflows run stack tools with `./.ai/rtk-run list` and
`./.ai/rtk-run run <tool>`, because an agent's shell does not load the `rtk`
alias the installer adds to `~/.zshrc` and `~/.bashrc`. What that file is
depends on how the project was set up:

| Install                                                            | `./.ai/rtk-run` in the project                                                                                                                                                                                                                                                                                               | Removed by                                        |
| :----------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| `install.sh --link`                                                | A link to the stack's own tracked `.ai/rtk-run`. It runs [`scripts/rtk-run.sh`](../scripts/rtk-run.sh) in your checkout, with every argument you pass.                                                                                                                                                                       | `lead-clean`                                      |
| `tech-lead-stack init` (npm), in a project not linked from a clone | A short script that runs the seven tools the npm package ships through `npx -y tech-lead-stack@<major> tool`, the same major version as the MCP server; for any other tool it prints a link and exits 2 ([how to switch](switch-to-npm.md#run-stack-tools-from-a-clone)). A `.ai/rtk-run` linked from a clone is left alone. | `npx -y tech-lead-stack@latest uninstall --apply` |

Neither holds a path from your machine, so there is nothing to add to your
`.gitignore`. `--ide-only` and `init --no-project` create neither.

`./.ai/rtk-run list` and `./.ai/rtk-run run --help` work in any linked project.
`./.ai/rtk-run run <tool>` first needs mission alignment: the
`.tls/mission-alignment.json` an agent writes in the project when it calls
`verify_mission_alignment`. Until then it says so and exits 1. The project is
the one folder the editor names; when it names more than one, the call writes
nothing and says to open only the project folder in the editor, then try again.
It also writes nothing when that folder is your home folder, or the toolbox
clone or a folder inside it (reached through a link too), and says how to point
it at the project. In the toolbox clone itself no record can exist, so
`./.ai/rtk-run run <tool>` asks for none there; in a project linked to the clone
it still does.

Some entries in `rtk.tools` name a skill instead of a command (for example
`vertical-slice`). `list` shows them as `skill <name>: <description>`, and `run`
does not run them: it names the skill to load with the MCP `get_skills` tool and
exits 1.

## What the toolbox keeps in your project: `.tls/`

Skills and stack tools save their files in your project, under
`.tls/output/<skill>/`, and the mission alignment record is
`.tls/mission-alignment.json`. Nothing goes under `.ai`: in a linked project its
tools and rules are links into the one toolbox clone, which every linked project
shares. `.tls/.gitignore` holds `*`, so git ignores the folder; your project's
own `.gitignore` is never changed.

The MCP server and the stack tool scripts never write or delete through a link
in `.tls`, and eval-harness reads its files there only when they are plain
files; skills that save with the agent's own file tool check for links first. A
repository you clone can hold links there that point at any file on your
machine, so a link where the toolbox saves a file is replaced by the file, and
when `.tls`, or a folder in it, is a link or a file, or a file eval-harness
reads is not a plain file, the toolbox stops and names it: remove or rename it,
then try again. Some other reads there still follow a link: the mission
alignment record, which `.ai/rtk-run` checks, and the files `pr-body-inject` and
`validate-gherkin` read. Moving them to the same checks is a planned follow-up.

One case is left: a program already running on your machine, with write access
to the project, could swap a folder for a link in the instant between the
toolbox's check and its write. A repository you clone cannot do that on its own;
it needs such a program running at the same time.

**After upgrading from an earlier version.** Earlier versions wrote these files
into the clone. Nothing reads them any more, and they can be deleted:
`<clone>/.ai/output`, `<clone>/.ai/evidence`, `<clone>/.ai/tmp` and
`<clone>/.ai/.mission-alignment.json`.

## Command reference

**Installing** (run these in your project, with the path of your clone in place
of `./install.sh`)

| Command                                   | What it does                                      |
| :---------------------------------------- | :------------------------------------------------ |
| `./install.sh --link .`                   | Link the current project, auto-detect editors     |
| `./install.sh --link . --ide <mode>`      | Target one editor explicitly                      |
| `./install.sh --link . --ide-only`        | Editor setup only, write nothing into the project |
| `./install.sh --link . --mcp-name <name>` | Register under another name, with command files   |
| `./install.sh --link . --pm`              | Also install a pack: `--design`, `--pm`, `--hr`   |
| `./install.sh --link /path/to/project`    | Link a project other than the current directory   |
| `./install.sh --help`                     | Show all flags                                    |

`--ide` accepts `auto`, `cursor`, `continue`, `claude-code`, `cline`, `gemini`,
or `none`. The Developer pack is always installed; `--design`, `--pm` and `--hr`
add the optional [packs](packs.md), and a pack you installed earlier stays.
`tech-lead-stack init` takes the same three flags, and its summary lists the
packs you have and the command for each one you do not. Its `--ide` takes a
comma-separated list of editor names, also `claude-desktop`, `codex` and
`antigravity`.

**Uninstalling**

| Command                       | What it does                                                                    |
| :---------------------------- | :------------------------------------------------------------------------------ |
| `lead-clean`                  | Unlink the current project. Editor setup untouched                              |
| `lead-clean /path/to/project` | Unlink a different project                                                      |
| `lead-clean --dry-run`        | Preview the project unlink, delete nothing                                      |
| `lead-clean --global`         | Unlink the current project, and preview what a full editor removal would delete |
| `lead-clean --global --apply` | Unlink the current project, and remove the editor setup from this machine       |

For an npm install, `npx -y tech-lead-stack@latest uninstall` shows what it
would remove: the toolbox's editor entries, the files `init` copied and the read
guard. Add `--apply` to remove them. Your settings file, usage events still
waiting to be sent, and RTK are kept.

**Shorthand**

Run `npm link` once inside the tech-lead-stack checkout and you get `lead-init`,
`lead-clean` and `lead-run` on your PATH, with no hardcoded paths in your shell
config. Every `./install.sh --link .` above can then be written
`lead-init --link .`.

## What each platform gets, and how to remove it

| Platform             | Install flag        | What it writes                                                                                 | Slash commands?          |
| :------------------- | :------------------ | :--------------------------------------------------------------------------------------------- | :----------------------- |
| Claude Code          | `--ide claude-code` | `~/.claude.json` (a `tls` entry; no command files), `~/.claude/settings.json` (the read guard) | Yes, `/tls:<name> (MCP)` |
| Claude Code          | `--mcp-name <name>` | `~/.claude/commands/tls/`, `~/.claude.json`                                                    | Yes, `/tls:<name>`       |
| Cursor               | `--ide cursor`      | `~/.cursor/skills/`, `~/.cursor/mcp.json`                                                      | Skills UI                |
| Continue             | `--ide continue`    | `~/.continue/config.yaml`, `~/.continue/prompts/`                                              | Prompt menu              |
| Cline                | `--ide cline`       | Cline's `cline_mcp_settings.json` in VS Code global storage                                    | No, MCP only             |
| Gemini CLI / Desktop | `--ide gemini`      | `~/.gemini/settings.json`                                                                      | No, MCP only             |
| Claude Desktop       | auto-detected       | `claude_desktop_config.json`                                                                   | No, MCP only             |
| Antigravity          | manual              | Workflows pasted into Agent Manager                                                            | Yes, via Agent Manager   |
| Codex                | manual              | `codex mcp add` writes `~/.codex/config.toml`                                                  | Not tested               |

**The read guard.** An agent gets a skill only from the MCP server, with
`get_skills` (or a command you pick). `tech-lead-stack init` therefore adds a
hook, after showing it and asking, to each editor that has one. The hook runs
`~/.tech-lead-stack/hooks/read-guard.mjs`, which refuses a read or search of
skill files on disk, a fetch of the toolbox's GitHub sources, and
`npm`/`pnpm`/`yarn`/`bun` `pack`, `view`, `show`, `info`, `install`, `i` or
`add` of the toolbox package or repository; `npx`, `bunx` and `pnpm dlx` are
allowed. It tells the agent to use `get_skills`. It lives in Claude Code's
`settings.json`, `~/.cursor/hooks.json`, `~/.gemini/settings.json`,
`~/.codex/hooks.json` and, for Antigravity, `~/.gemini/config/hooks.json`. Codex
and Antigravity get only this hook from `init` (`--ide codex`,
`--ide antigravity`); their MCP entry is added by hand. `uninstall --apply`
removes the hook. Details:
[The read guard](editors/claude-code.md#the-read-guard).

Cline and Gemini get no generated command files to remove. The MCP server also
serves every skill as an MCP prompt, so editors that list prompts should show
them from the server entry (Gemini CLI as `/<skill>`); this is not tested here.

With `init` (and [`install.sh`](../install.sh), which runs `init` for Claude
Code), Claude Code gets its slash commands the same way: the server is
registered as `tls` and Claude Code lists its prompts as `/tls:<skill> (MCP)`,
so `init` normally writes no command files and removes the ones an earlier
install wrote. Behind a gateway, `init` adds a prompts-only `tls` entry beside
it (see
[docs/mcp-proxy-setup.md](mcp-proxy-setup.md#slash-commands-beside-a-gateway)).
Run from a clone, `init` registers that clone and moves entries that start the
toolbox from npm onto it. Command files are written only by
`install.sh --mcp-name <name>`, and by `init` when Claude Code already reaches
the toolbox under a name other than `tls` and gets no `tls` entry.

Antigravity stores its state as protobuf rather than JSON, so it cannot be
configured or cleaned automatically. Remove its workflows through Agent Manager.

## Removing the editor setup, on every platform

One command covers all of them:

```bash
lead-clean --global --dry-run # preview
lead-clean --global --apply   # remove
```

It covers Claude Code, Claude Desktop, Cursor, Continue, Gemini and Cline, not
Antigravity or Codex, and removes only what points at your checkout.
Specifically:

- **MCP registrations** are matched by the path they reference, not by name, so
  a server you renamed with `--mcp-name` is still found. Other servers in the
  same config file are left untouched, as are your account and session state.
- **Generated command directories** are deleted outright, since the installer
  owns them completely, unless another install (npm, or another clone) wrote
  them.
- **Symlinked skills and prompts** are removed only when the link points into
  your checkout; copies `init` made from it, only when you did not change them.
  Anything else in those directories stays.
- **The install record** (`~/.tech-lead-stack/installed.json`) is removed when
  it is this clone's. If `init` copied files into projects, those files stay,
  the record keeps only them, and the output names the command that removes
  them.
- **The `rtk` shell alias** is stripped from `~/.zshrc` and `~/.bashrc`.

Every JSON file it edits is backed up to `<file>.bak` first; an older `.bak` is
kept as `<file>.bak.1`, `.bak.2` and so on. A file that cannot be backed up is
not changed. The file keeps its permissions (a private file stays private), and
the preview is the default so you always see this list before anything on it is
deleted. The project you run it in is unlinked at once, also in that preview:
add `--dry-run` to preview both.

Afterwards, restart your editor so it drops the removed MCP servers, and open a
new terminal so the removed alias disappears.

### The Claude Desktop extension

The extension is not touched by `lead-clean` or `uninstall`. Remove it in Claude
Desktop, on the settings screen that lists extensions. Its packs stay recorded
in `~/.tech-lead-stack/installed.json`; delete that file only if you do not use
`init` on this computer.

## Keeping editor files current

Claude Code command files (when an install writes them) and, for
`tech-lead-stack init`, the Cursor skills and Continue prompts it copies are
recorded in `~/.tech-lead-stack/installed.json`. Each time the MCP server
starts, it brings them up to its own release, so you do not need to re-run the
installer after an update:

| Install                               | Refreshes from  | When                            |
| :------------------------------------ | :-------------- | :------------------------------ |
| `tech-lead-stack init` (npm)          | the npm package | the session after a new release |
| [`install.sh`](../install.sh) (clone) | your checkout   | the session after a `git pull`  |

- Only files the record says are tls's are touched. A file you edited is left
  alone (`npx tech-lead-stack doctor` lists it); re-running the installer
  replaces it and keeps your copy in `~/.tech-lead-stack/backup/<date>-…/`.
- Installs made by `init` 1.1.0–2.1.0 are taken over automatically on the first
  session start; doctor says if one cannot be, and `init` fixes it.
- An install made before [packs](packs.md) existed becomes the Developer pack at
  that first start: product manager, recruiting and design files you did not
  edit are removed, and a file you edited is kept and listed by doctor. Run
  `init --design`, `--pm` or `--hr` to have a pack again. With
  `TLS_AUTO_REFRESH=0` nothing is removed and doctor says the change is pending.
- You are told about that change once: the first time an assistant loads or
  lists skills afterwards, its answer ends with a note that says what was
  removed, what was kept, the command for each pack, and to run
  `tech-lead-stack init` once to add the read guard (a hook that stops an
  assistant from reading skill files on disk). `doctor` shows the same until
  then. The note is `~/.tech-lead-stack/upgrade-note.json`.
- A clone install refreshes from the checkout, so keep that folder.
- An older clone install left links in `~/.cursor/skills` that point at skill
  files in the checkout. The next session start replaces them with the current
  Cursor files. A project whose `.ai` folder is still a link to the checkout is
  reported by `doctor`; run `install.sh --link .` in that project again.
- `TLS_AUTO_REFRESH=0` in the server's environment turns the refresh off.
- Project workflow copies (`<project>/.agents/`) are not refreshed
  automatically, to avoid unexpected changes in your repositories; re-run `init`
  in that project. One thing is automatic: a copy tls wrote and you did not
  change is removed when its skill no longer ships or belongs to a pack you do
  not have. A file of yours in that folder is never replaced or removed.

## Safety

`lead-clean` refuses to run against your home directory, the filesystem root, or
the tech-lead-stack repository itself. A copied file you have since edited, such
as a customised pull request template, is kept and reported rather than deleted.
In the project, a symlink with one of the toolbox's names (such as `AGENTS.md`,
`.agents` or `.ai`) is removed only when it points into a toolbox clone. A link
of your own (`AGENTS.md` to `CLAUDE.md`) stays. So does a link that points
nowhere, for example after you moved the clone: the report gives the command to
delete it. A real file or folder, such as your own `.ai` directory, is kept.
