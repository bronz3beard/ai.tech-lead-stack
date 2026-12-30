# Switch Tech-Lead Stack to npm

[← Back to the README](../README.md)

You set up Tech-Lead Stack by downloading its code into a folder and running
[`install.sh`](../install.sh). It now installs from npm, and your coding apps
always start the newest version. These steps remove the old setup, then an AI
assistant walks you through a fresh one. If you like, step 6 brings your API
keys and other settings over from the old folder first.

## Before you start

- Open **Terminal**, and do every step in that same window.
- You need Node.js 26 or later. `node -v` shows yours; if it is older, install
  the current version from [nodejs.org](https://nodejs.org) first.
- Know which folder you downloaded Tech-Lead Stack into: the one with
  [`install.sh`](../install.sh) in it. Not sure? In Claude Code,
  `claude mcp get tls`, or `claude mcp get tech-lead-stack` for an older setup,
  shows it (use your gateway's name instead if you use a gateway). It is the
  part in front of `/packages/core/dist/mcp-server.mjs` or
  `/dist/mcp-server.mjs`, or the part after `--prefix`.
- Decide whether to start clean or keep your old settings (your Anthropic and
  Gemini API keys, for example). Starting clean? Have them ready to enter again.
  Keeping them? Step 6 copies them over.
- Sending usage metrics to a metrics server? Have its address and an agent token
  from it ready before step 7 ([Usage metrics](usage-metrics.md)).
- Moving a gateway to npm as well? Do that first, with its own guide, then come
  back here.

## 1. Quit your coding apps

Quit every app that uses Tech-Lead Stack: Claude Code, Claude Desktop, Cursor,
VS Code (for Continue or Cline), Gemini CLI, Antigravity and any others.

## 2. Tell Terminal where your old folder is

Change the path to your folder, then run both lines.

```bash
OLD=~/tech-lead-stack
ls "$OLD/install.sh"
```

The second line should print the path back. If it says "No such file or
directory", the path is wrong: fix it and run both lines again.

## 3. Check the new version is out

```bash
npx -y tech-lead-stack@latest help
```

The list should include `init` and `uninstall`. If it doesn't, the new version
isn't released yet: stop here and keep using your current setup.

## 4. Unlink each project that uses it

This lists every project linked to the old folder:

```bash
find ~ -maxdepth 5 -type l -name .agents -lname "$OLD*" 2>/dev/null
```

Each line ends in `/.agents`; the part in front of it is a project. For each
one, go into it and unlink it (change the path to the project):

```bash
cd ~/code/my-app
bash "$OLD/scripts/cleanup.sh"
```

This removes the links to the old folder (`.agents`, `AGENTS.md`, and the links
in `.ai`, or `.ai` itself in an older setup). Your own files are not touched. It
also removes the pull request template the old installer copied into `.github`,
if you never changed it; to keep it, run
`git checkout .github/PULL_REQUEST_TEMPLATE.md` afterwards.

## 5. Remove the old setup from your apps

Stay in the last project folder from step 4; this won't run from your home
folder. First see what it will remove:

```bash
bash "$OLD/scripts/cleanup.sh" --global
```

Then remove it:

```bash
bash "$OLD/scripts/cleanup.sh" --global --apply
```

This removes the old connections from each app, the old `/tls:` commands in
Claude Code, the old Cursor skills and Continue prompts, and the `rtk` shortcut
the old installer added to your shell. A gateway stays as it is: the output says
what to delete from it by hand (its `DOWNSTREAM_MCP`). Each file it edits is
backed up next to itself as `.bak` first.

## 6. Optional: bring your old settings over

Skip this step for a clean start. To keep your API keys and other settings, copy
your old settings file to where the new version reads it:

```bash
mkdir -p ~/.tech-lead-stack
cp -pn "$OLD/.env" ~/.tech-lead-stack/.env
chmod 600 ~/.tech-lead-stack/.env
```

This copies only. It never replaces a file that is already there, and nothing in
the old folder changes. If you send usage metrics, `TECH_LEAD_STACK_URL` and
`TECH_LEAD_API_KEY` come along, so events keep going to the same metrics server.
An old file may also hold settings the toolbox does not use, such as a database
address: delete those lines, so no password is left where nothing needs it.

Then fix settings that still point to the old folder:

```bash
grep -n "$OLD" ~/.tech-lead-stack/.env
```

Nothing printed? Go to step 7. Otherwise open the settings file (on Linux or
WSL, use `nano` instead of `open -e`):

```bash
open -e ~/.tech-lead-stack/.env
```

Delete each line that was printed. The usual ones start with
`TECH_LEAD_STACK_ROOT=` or `REPO_ROOT=`: left in, they would make the new
version read its skills from the old folder. Save the file, then run the `grep`
line again: it should print nothing now.

## 7. Set it up fresh with the AI setup prompt

Open your AI coding assistant (Claude Code, Cursor, Gemini or any other) in one
of your projects. Copy the prompt from
[Set this up with an AI assistant](agent-setup.md) and paste it in.

The assistant checks your computer, asks what you want help with, and runs the
fresh install for you:

- it connects each of your apps, or leaves the tools to your gateway if you use
  one;
- it sets up the `/tls:` commands (in Claude Code the toolbox serves them
  itself, as an entry named `tls`), Cursor skills, Continue prompts, the
  project's workflow files and its `.ai/rtk-run`, and RTK;
- it tells you where to add your API keys, and for usage metrics your metrics
  server's address and agent token, so they never pass through the chat.

If something is missing, such as Node.js, it stops and tells you how to get it.
Tell it when you're ready and it carries on. It finishes by checking the whole
setup and giving you a short "start here" summary. If you brought your settings
over in step 6, it sees your keys are already set and won't ask for them.

No assistant to hand? Run the same fresh install yourself, in a project folder:
`npx -y tech-lead-stack@latest init`. It lists every change, asks once, then
offers to take your keys.

## 8. Add the workflow files to your other projects

Your apps are done, so in each other project from step 4 this only adds the
workflow files and `.ai/rtk-run`. Run it in the top folder of the project's git
repository. `init` keeps your `--behind-gateway`, `--no-rtk` and `--ide` choices
from the first time and says so.

```bash
cd ~/code/another-app
npx -y tech-lead-stack@latest init --yes
```

## 9. Check everything

Open a **new** Terminal window, so the old `rtk` shortcut is gone, then run:

```bash
npx -y tech-lead-stack@latest doctor
```

The last line should say **Everything needed is in place**. If not, each line
marked ! or ✗ has a line under it starting with → that says what to do. Lines
marked · are optional extras. Then restart your coding apps: in Claude Code,
type `/tls:` to see the commands.

## 10. Decide what to do with the old folder

Only when everything above works, drag the old folder to the Trash. Settings you
brought over in step 6 are safe: they now live in `~/.tech-lead-stack`.

If anything stops working, drag it back out and
[tell us what happened](https://github.com/bronz3beard/ai.tech-lead-stack/issues).

> **From now on,** there is nothing to update by hand: your apps start the
> newest version of the same major release each time, and that brings your
> commands and skills up to date too. Any you edited are left alone. When
> `doctor` says some are from an older version, refresh them with
> `npx -y tech-lead-stack@latest init`: it also replaces the ones you edited in
> your apps, and keeps your copy in `~/.tech-lead-stack/backup/`.

The npm version keeps no skill files on your computer. The skills come in one
packed file that only the toolbox reads, so an assistant loads a skill with the
`get_skills` tool (or a `/tls:` command) and never from a file. If you kept the
old folder, its skill files are still readable there; tell your assistant to use
`get_skills`.

To remove it all later: `npx -y tech-lead-stack@latest uninstall` shows what it
would remove, and `--apply` removes it. Your settings file and RTK are kept.

## Run stack tools from a clone

Some skills run a stack tool with `./.ai/rtk-run`, for example
`./.ai/rtk-run run validate-findings <file>`. Those tools are scripts. The npm
package includes seven of them: `ai-impact-baseline`, `check-design-budgets`,
`check-slice`, `check-story`, `delivery-forecast`, `eval-harness` and
`slice-baseline`. In a project set up with `init`, `./.ai/rtk-run run <tool>`
runs those through `npx -y tech-lead-stack@<major> tool <tool>`, so the same
command works in both kinds of install. `<major>` is the major version of the
package that ran `init`, the same one your editor's MCP server runs: the tools
then take the flags that its skills name. Run `init` again after a new major
version, and it writes that in. Run it again too when a tool on this list says
it needs a clone: your `./.ai/rtk-run` was written before that tool was added.
For every other tool `./.ai/rtk-run` prints a link to this section and stops
with exit code 2. The skills, commands and everything else keep working.

To run the other tools, set that project up from a downloaded copy (a clone)
instead:

1. Download it once:
   `git clone https://github.com/bronz3beard/ai.tech-lead-stack.git ~/tech-lead-stack`.
2. Remove what `init` put in the project, so the installer can link
   `.ai/rtk-run` and `.agents`:
   `npx -y tech-lead-stack@latest uninstall --apply`. It removes the
   `.ai/rtk-run` stand-in and the workflow copies in `.agents` (in every project
   `init` set up, with `init`'s setup in your apps, which step 3 replaces), and
   keeps any file you changed or added.
3. In the project, run `bash ~/tech-lead-stack/install.sh --link .` (the
   [clone install](../README.md#1-installation); it also points your coding apps
   at the clone). `./.ai/rtk-run list` then lists the tools. Your own `.ai`
   folder can stay. If `.ai/rtk-run`, `.ai/policies`, `.ai/hooks` or `.agents`
   is still a real folder or file, the installer stops before changing anything
   and says so (`<project>/.agents is a real folder …`): move out what you want
   to keep, delete that folder or file, and run it again. To keep it instead,
   skip this step and run `bash ~/tech-lead-stack/scripts/rtk-run.sh` wherever a
   skill says `./.ai/rtk-run`.
