# Packs

[← Back to the README](../README.md)

The toolbox installs in groups called packs. Everyone gets the **Developer**
pack. Three more are optional, and you add each one with a single command.

## The four packs

| Pack             | What it holds                                                                                                                              | How you get it  |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :-------------- |
| Developer        | Everyday engineering, planning, the dev team and feature orchestrators, handovers and project status, reports, and `init` itself           | Always          |
| Design and UI    | `ui-spec-generator`, `design-system-review`, `style-logic-exporter`                                                                        | `init --design` |
| Product managers | The nine `pm-` skills: stories, task specs, estimates, risks, backlog checks, action items, meeting context, client updates, newsletters   | `init --pm`     |
| Recruiting       | The seven `hr-` skills: intake briefs, job descriptions, job ads, candidate sourcing, interview scoring, shortlists, client status updates | `init --hr`     |

[Skills](skills.md) lists the Developer and Design skills; the PM and HR ones
are in [Workflows](workflows.md). A skill's pack is the `pack:` line in its
frontmatter; without one it follows the skill's folder (`.ai/skills` is
Developer, `.ai/pm-skills` is Product managers, `.ai/hr-skills` is Recruiting).

## Adding a pack

**Just ask.** In any app connected to the toolbox, type "add the recruiting
skills" (or "product manager", or "design"). The agent calls the `add_pack`
tool, which records the pack. No terminal is needed. If the new commands do not
show in the menu, restart the app. There is no tool to remove a pack.

### With `init`

At the first install, name the packs you want. The flags combine:

```bash
npx -y tech-lead-stack@latest init --pm --design
```

Later, run `init` again with the flag. On a computer that is already set up it
adds the pack and asks you nothing:

```bash
npx -y tech-lead-stack@latest init --hr
```

Because it asks nothing, that run changes nothing else: an editor you installed
since, RTK or the read guard waits for a plain `init` (or add `--yes` to do it
all at once).

From a clone, the same flags work on [`install.sh`](../install.sh). In your
project's folder:

```bash
/path/to/tech-lead-stack/install.sh --link . --pm
```

A plain `init` never removes a pack. Your packs are recorded in
`~/.tech-lead-stack/installed.json`, under `packs`.

Without `init`, the app's own settings can name packs:
[`TLS_PACKS`](configuration.md#packs-from-the-apps-settings).

## What a pack changes

Your packs decide what you are offered, not what exists:

- The `/` menu in your editor (slash commands and MCP prompts) shows the
  commands of your packs only. Each one reads `<category> · <summary>`, for
  example `Planning · A full, step-by-step implementation plan` (the skill's
  `category:` and `summary:`, 80 characters at most); Cursor skills and Continue
  prompts carry the same line as their description.
- `list_skills` lists the skills of your packs, and ends with the command that
  adds each pack you do not have.
- The files `init` copies (Cursor skills, Continue prompts, the workflow files
  in a project) cover your packs only.

`get_skills` still loads any skill by name, whichever packs you have. If the
toolbox runs from a clone and `init` never ran, there is no record, and the menu
shows the Developer pack.

## What an upgrade does

Before packs, every install got everything. The first time a newer version
starts on your computer, it turns the install into the Developer pack:

- Product manager, recruiting and design command files that you did not edit are
  removed, with the files of skills that no longer ship.
- A file you edited is kept, and you are told which ones.
- You are told once, in your editor, what was removed and the one command that
  brings each pack back. The same note asks you to run `init` once, to add the
  read guard: a hook in your editors that stops an agent from reading skill
  files on disk, so skills reach it only through `get_skills`.

To keep a pack across the upgrade, run `init` with its flag once. Set
`TLS_AUTO_REFRESH=0` to stop the automatic change; `doctor` then says it is
waiting.
