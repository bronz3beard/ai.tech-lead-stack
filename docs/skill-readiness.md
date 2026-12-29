# Skills Readiness — What Changed and Why

> A record of the changes introduced in PR #74 (Skills Readiness Pass), merged
> on 2026-07-13 as `f735334`. It is written for two audiences: a developer who
> has never worked with this codebase before, and an AI agent encountering these
> files for the first time.
>
> The sections on how things work describe the toolbox as it is now. Only the
> "before this PR" passages are history. The Cursor manifest they mention
> (`.ai/cursor-skills.manifest`) was removed in December 2026: Cursor skills are
> now stubs written from `.ai/agent-surfaces.json` (see
> [the Cursor guide](editors/cursor.md)).

---

## Table of Contents

1. [The problem this solved](#1-the-problem-this-solved)
2. [The three new frontmatter fields](#2-the-three-new-frontmatter-fields)
3. [The Runtime modes section](#3-the-runtime-modes-section)
4. [The generate-skill-registry script](#4-the-generate-skill-registry-script)
5. [The validator upgrade](#5-the-validator-upgrade)
6. [The three targeted fixes (F3, F4, F5)](#6-the-three-targeted-fixes-f3-f4-f5)
7. [The skill template update](#7-the-skill-template-update)
8. [Who this affects and how](#8-who-this-affects-and-how)
9. [The one known limitation](#9-the-one-known-limitation)
10. [How to add a new skill](#10-how-to-add-a-new-skill)

---

## 1. The problem this solved

Before this PR, the skill discovery situation was broken in three different ways
depending on where you were working:

**In an MCP-connected IDE** (Antigravity, Claude Code, Cline, Cursor, Continue,
VS Code with the tech-lead-stack MCP server): the server globs `.ai/skills/*.md`
on every call to `get_skills` or `list_skills`, so the agent could see all 29
skills. This worked.

**In Cursor via the manifest**: Cursor installs skills by reading
`.ai/cursor-skills.manifest`. Before this PR, that file listed only 19 of the 29
skills. Ten skills were invisible to Cursor — including `feature-orchestrator`
(the flagship skill) and `reflexion-loop`. An agent using Cursor would never see
them.

**In the README skill table**: the table listed 19 skills. No human reading the
documentation would know the other ten existed.

**In any AI agent reading the skill files directly**: 21 of 29 skills had no
information about what they could do in read-only chat versus a write-capable
IDE. An agent had to guess. In some cases, a skill that required file writes
(and therefore would silently fail in a read-only context) looked identical to
one that worked purely as an advisor.

On top of this, three specific skills had content problems: `knowledge-manager`
hardcoded a local file-system path as though it were the only storage interface,
two skills had no verification gate (violating Pillar 3), and one skill had a
`cost` field in the wrong format.

**The core consequence of all this:** the skill catalog was fragmented. Three
different surfaces — MCP server, Cursor manifest, and README — each showed a
different subset of the same skills, and none of them matched. The manifest and
README table were maintained by hand, which meant they drifted the moment anyone
added or changed a skill.

This PR fixed all of it.

---

## 2. The three new frontmatter fields

Every skill file in `.ai/skills/` now has two new fields at the top of its YAML
frontmatter block, and the `cost` field has a stricter enforced format.

### `modes`

```yaml
modes: [read-only, write, mcp]
```

This is a list. The valid values are `read-only`, `write`, and `mcp`. Every
skill includes `read-only` — that is enforced by the validator and is
non-negotiable. The other two are additive:

- `write` means the skill can edit files, run commands, or make changes to the
  project. A skill with only `read-only` and not `write` is purely advisory — it
  produces plans, blueprints, analyses, and advice, but never touches files.
- `mcp` means the skill requires MCP tool calls — specifically tools like
  `get_skills`, `list_skills`, `verify_mission_alignment`, or the Knowledge Item
  tools. A skill that only needs to read files and the agent's context does not
  need `mcp`. One that calls `create_knowledge_item` does.

The value of this field is that it is now **machine-readable**. Before this PR,
the distinction between "this skill edits files" and "this skill only advises"
existed only in the prose of the skill body — an agent had to read and interpret
natural language to figure it out, and could get it wrong. After this PR, the
`dev-team-orchestrator` and any other routing skill can check `modes` before
invoking a chained skill, and deterministically decide whether to invoke it or
skip it based on the current execution context.

### `surface`

```yaml
surface: public
# or
surface: internal
```

This field classifies whether the skill is intended for end users and general
agents (`public`), or whether it is support infrastructure consumed by other
skills or internal tooling (`internal`).

The practical consequence: the `generate-skill-registry` script (see below)
places `public` skills in the main table of [`docs/skills.md`](skills.md), and
`internal` skills in a separate smaller table below it. An editor's command list
follows the eligibility rule in section 4, so it shows the skills a developer
would invoke deliberately, not the plumbing.

The internal skills are: `dev-team-core`, `handovers-guide`,
`knowledge-manager`, `mission-control`, `operational-boundaries`,
`reflexion-loop-core`, `user-story-template`, and `vertical-slice-template`.

> [!NOTE] `codebase-onboarding-intelligence` and `weekly-leadership-report` were
> listed here as internal in an earlier revision. Both are `surface: public` now
> and appear in the main skill table. The generated `.ai/agent-surfaces.json` is
> the authoritative list; this prose is a summary.

### `cost`

```yaml
cost: ~450 tokens
```

The `cost` field existed before this PR, but its format was inconsistent — some
files had `~400 tokens`, some had `~400tokens`, some had other variations. The
validator now enforces a strict regex: the value must match `~N tokens` exactly
(a tilde, a number, a space, the word "tokens"). Any other format fails
validation. So does a number that is more than 25% off the file's size in bytes
divided by 4.

This matters because `cost` is the mechanism by which an orchestrating agent can
estimate the token budget of a plan before executing it. If ten skills are
chained in a workflow and each has a `cost` field, the orchestrator can sum them
and decide whether to proceed or warn the user. That only works if the format is
consistent and parseable.

---

## 3. The Runtime modes section

With this PR every skill got a `## Runtime modes` section immediately after the
skill title. Most skills in `.ai/skills` still have it; some newer ones, such as
`retro` and `eval-harness`, and the `pm-` and `hr-` skills do not, and no check
asks for it. It is one or two sentences and follows this pattern (taken directly
from `feature-orchestrator`, which was the house model):

```
## Runtime modes
Produces a verifiable implementation blueprint in read-only chat, and executes
+ verifies the implement phase in an IDE/MCP agent.
```

The first sentence describes what the skill delivers in read-only chat (the web
UI, or any agent session without file-write access). The second describes what
it additionally does when running in a write-capable IDE agent.

**Why this matters for a human:** it tells you immediately whether you can use
this skill in the Claude web UI for a planning conversation, or whether you need
to open Cursor or Antigravity for it to do anything useful.

**Why this matters for an agent:** it gives the agent a natural language
statement of capability at the top of the file, before it has to read the full
instructions. An agent doing a quick capability check does not need to parse the
entire skill body — the Runtime modes section tells it what it needs to know in
one sentence.

This section is intentional about not naming specific agent brands in the
normative sentence. "In an IDE/MCP agent" is correct regardless of whether the
agent is Antigravity, Cursor, Continue, Claude Code, or anything else.
Compatibility notes ("tested in Antigravity, Cursor") belong on a separate line
if the skill already had them.

---

## 4. The generate-skill-registry script

**File:**
[`packages/core/scripts/generate-skill-registry.ts`](../packages/core/scripts/generate-skill-registry.ts)
**Run with:** `npm run generate:registry`

This is the most important piece of infrastructure for keeping documentation
accurate. It eliminates the class of problem where the skills table, the surface
index, and the actual skill files disagree with each other.

### What it does

The script reads every `.md` file in `.ai/skills/`, parses the YAML frontmatter
using `gray-matter`, validates it against the shared Zod schema in
[`packages/core/src/lib/skills/frontmatter-schema.ts`](../packages/core/src/lib/skills/frontmatter-schema.ts)
and then generates four outputs (and rewrites the launchers and the
`# tls-guard:` lines when they are out of date). The schema is strict: an
unknown key or a missing `minModelClass` fails the run.

**1. The skills table** — the script finds the `<!-- SKILLS_TABLE:START -->` and
`<!-- SKILLS_TABLE:END -->` markers in [`docs/skills.md`](skills.md) and
replaces everything between them with a freshly generated table. The table now
has a Modes column. Public skills get the full six-column table (Skill,
Description, How it works, Use Case, Modes, Est. Context Footprint). Internal
skills get a smaller table underneath with four columns (no How it works or Use
Case).

**2. `.ai/skills.graph.json`** — the dependency graph the MCP server reads,
containing one node per skill with its phase, kind, ownership, targets, and the
`requires` / `suggests` edges between skills.

**3. `.ai/agent-surfaces.json`** — the agent-agnostic surface index that every
installer adapter reads. See the next section.

**4. `.github/badges/agent-surfaces.json`** — a Shields.io endpoint file holding
the number of surface entries. The README's "agent surfaces" badge reads it from
`main`, and `--check` fails if it has drifted from the index.

### The agent surface index

`.ai/agent-surfaces.json` answers one question that no other file could answer
without guessing: **for a given IDE command, which skill does it actually
invoke?**

Workflow launchers and the skills they call frequently have different names.
`plan.md` calls `planning-expert`. `init.md` calls `mission-control`.
`verify-changes.md` calls `visual-verifier`. More than a third of the
engineering workflows (17 of 44) diverge this way. Before this index existed,
every installer had to re-derive the mapping by parsing prose out of the
workflow body, and each one would have got it slightly wrong in a different way.

The index covers all three domains (`.ai/skills`, `.ai/pm-skills`,
`.ai/hr-skills` with their matching workflow directories) and records, per
entry: the command name, the resolved skill, the path of the workflow file, the
domain, the pack, the `surface`, `modes`, `cost`, `category`, `audience` and
`summary` of the skill, and two derived booleans.

**The eligibility rule.** An entry is offered to an IDE (`ideEligible: true`)
when either:

1. A workflow launcher exists for it, which is an explicit statement of intent
   that this belongs in an IDE; or
2. It is `surface: public` **and** its `modes` include `mcp`.

This keeps the gate in frontmatter, where it is agent-agnostic, rather than in
any one client's installer. `surface: internal` skills stay out of command
pickers unless a workflow deliberately exposes them, and a skill that never
declared itself MCP-callable is never offered through an MCP-backed command.

**Build-time validation.** Generation fails if a workflow names a skill that
does not exist, names nothing usable, or if an entry would be offered to an IDE
without declaring `mcp`. That last check is what surfaces contradictions between
a skill's declared modes and where it is actually exposed. Adding this
validation caught four real defects on its first run: two workflows with an
empty or missing `skillName`, one pointing at a skill that was never written,
and one skill exposed to IDEs without declaring `mcp`.

**Consumers.** The Claude Code command generator
([`packages/core/src/install/ide-commands.mjs`](../packages/core/src/install/ide-commands.mjs),
used by `install.sh --ide claude-code --mcp-name <name>`, and by `init` when
Claude Code reaches the toolbox under another name) reads it. The MCP server
reads it too: `list_skills` lists the entries of the packs you installed,
`get_skills` resolves a command name to its skill, and every `ideEligible` entry
of those packs is served as an MCP prompt (the slash commands editors such as
Claude Code list as `/tls:<name> (MCP)`). The Cursor skills, and the Continue
prompts and project workflow files that `init` copies, are chosen from it too
([`packages/core/src/install/surfaces.mjs`](../packages/core/src/install/surfaces.mjs)).

### Why this approach

Before this PR, both the manifest and the README table were maintained by hand.
Every time a new skill was added, a developer had to remember to update two
separate files in two different formats. Both routinely drifted.

Now neither the skills table nor the index is hand-edited. They are **generated
artifacts**. The source of truth is the skill frontmatter. Running
`generate:registry` is the only correct way to update them. The validator
enforces this — it will fail if the committed skills table or index does not
match what the generator would produce from the current frontmatter.

### The idempotence guarantee

Two runs in a row must give the same content. Only `generatedAt` in
`.ai/skills.graph.json` and `.ai/agent-surfaces.json` differs, and the script
writes both without Prettier's layout. The check ignores both, so this is how
you verify it:

```bash
npm run generate:registry
npm run generate:registry -- --check
```

The check should pass. If it does not, the script has a non-deterministic output
— a bug to report.

### The `--check` flag

```bash
pnpm run generate:registry --check
```

In check mode, the script generates the skills table and index in memory and
compares them to the committed versions. If they differ, it exits non-zero with
an error message. This is called automatically by `validate-skills.sh` at the
end of every validation run, making registry drift a CI failure rather than
something you discover when an agent can't find a skill.

---

## 5. The validator upgrade

**File:** [`scripts/validate-skills.sh`](../scripts/validate-skills.sh) **Run
with:** `npm run validate:skills`

The validator existed before this PR. It checked for a frontmatter start marker,
a `name` field, a `description` field, and a `cost` field. After this PR it
checks all of the above plus:

- `cost` format: must match `~N tokens` exactly (enforced by regex, not just
  field presence)
- `modes` presence and validity: must be present; every value in the list must
  be one of `read-only`, `write`, `mcp`; `read-only` must be in the list
- `surface` presence and validity: must be present; must be exactly `public` or
  `internal`
- Registry drift: calls `generate-skill-registry.ts --check` at the end; if the
  committed skills table or index would be changed by re-running the generator,
  the validator fails

The validator outputs GitHub Actions error annotation format
(`::error file=...::`) so failures show up as inline annotations in CI rather
than buried in log output.

> [!NOTE] Since 2026-12 the per-field grep checks are gone. The validator runs
> [`packages/core/scripts/validate-skill-frontmatter.ts`](../packages/core/scripts/validate-skill-frontmatter.ts),
> which checks each file against the shared Zod schema in
> [`packages/core/src/lib/skills/frontmatter-schema.ts`](../packages/core/src/lib/skills/frontmatter-schema.ts):
> the same rules as above, plus required `kind`, `domain`, `ownership`,
> `targets` and `minModelClass`, and no unknown keys. The hand-written
> `.ai/schemas/skill.frontmatter.schema.json` copy, which nothing read, was
> removed. The Zod schema is the only definition.

The combined effect: every change to a skill file is now validated for both its
own correctness (required fields, correct formats) and for its effect on the
registry (did you forget to run `generate:registry` after changing a skill's
`surface` or adding a new skill?). One command — `npm run validate:skills` —
catches both classes of error.

---

## 6. The three targeted fixes (F3, F4, F5)

These are specific content problems in three individual skill files, fixed in
the same PR because they were identified during the skills audit.

### F3 — `knowledge-manager.md`: storage path presented as the interface

**Before:** The skill described Antigravity's knowledge folder (under
`~/.gemini/`) as if it were the interface for interacting with Knowledge Items.
An agent reading this skill might attempt to read/write that path directly
rather than using the MCP tools.

**After:** The skill now presents the MCP tools (`list_knowledge_items`,
`read_knowledge_item`, `create_knowledge_item`) as the interface. The folder
(Antigravity's then; `KI_HOME`, default `~/.knowledge-items`, since the spring
clean) is described as where items are stored — a technical detail about where
data persists, not a thing an agent should address directly. This is the correct
abstraction: the tools are agent-agnostic and work regardless of which MCP
client is running; the folder is a storage detail.

### F4 — `knowledge-manager.md` and `style-logic-exporter.md`: missing Verification Gate

**Before:** Neither skill had a `## Verification Gate` section. Pillar 3
(Production-Grade Ethos) requires every skill to define what hard evidence looks
like at the end of execution. Without this section, an agent using these skills
had no instruction to produce verifiable output — it could complete silently
with no evidence of what it actually did.

**After:** Both skills now have a `## Verification Gate` section that specifies
what must be pasted as evidence. For `style-logic-exporter`, this is the
exported design tokens or CLI verification output. For `knowledge-manager`, this
is a confirmation of the KI operation (create/update/read) with the relevant
item ID or content.

### F5 — `operational-boundaries.md`: `cost` field wrong format

**Before:** The `cost` field was in a format the new strict validator would
reject.

**After:** Updated to `~400 tokens` at the time (the skill has grown since). The
PR description notes Jules' token count reasoning for the estimate.

---

## 7. The skill template update

**File:** [`templates/SKILL_TEMPLATE.md`](../templates/SKILL_TEMPLATE.md)

The template is what Jules (or a human) uses as the starting point when creating
a new skill. Before this PR, a new skill created from the template would be
missing `modes` and `surface`, and would not have a `## Runtime modes` section.
It would fail validation immediately.

After this PR, the template included all fields that were required then, with
placeholder values, and the `## Runtime modes` section in the correct position.
Since then a public skill also needs `summary`, `category` and `audience`; the
template has them too. A skill made from it passes `validate:skills` once
`generate:registry` has run (see [section 10](#10-how-to-add-a-new-skill)).

---

## 8. Who this affects and how

**You, using the Claude web UI or any read-only chat agent:** You now get a
clear signal at the top of most skills (the Runtime modes line) telling you what
that skill can do in this context. Skills that require file writes will tell you
they operate in advisory mode in chat.

**You, using Cursor:** Before this PR, Cursor's skill picker showed 19 skills.
After this PR it showed 24 public skills plus all 26 workflow files; today it
shows one entry for each command of your [packs](packs.md).
`feature-orchestrator` and `reflexion-loop` — the two most important skills in
the stack — are now visible and installable in Cursor.

**You, using Antigravity or any MCP-connected IDE:** The MCP server already
globbed all skills, so you could always see all 29. What changes is that the
skills now tell agents their mode set in machine-readable frontmatter, meaning
the `dev-team-orchestrator` and similar routing skills can make deterministic
decisions about which skills to invoke based on the current execution context,
rather than guessing from prose.

**Jules and other cloud coding agents:** Any agent running via the `AGENTS.md`
standard now reads the `modes` field and knows immediately whether a skill is
safe to invoke in its execution context (cloud agent with only branch commit
access) without having to parse the full skill body.

**You, adding a new skill in the future:** You now have a one-command workflow:
add the skill, fill in the frontmatter correctly, write the body, run
`npm run generate:registry`, commit everything including the regenerated skills
table and index. Run `npm run validate:skills` to confirm. The validator will
catch format errors before CI does. See the next section for the exact steps.

---

## 9. The one known limitation

The `generate-skill-registry.ts` script contains a hardcoded `originalRows`
object that stores the "How it works" and "Use Case" columns for the 19 existing
public skills. These columns contain human-written descriptions that were in the
old README table but are not represented in any frontmatter field.

**Resolved since:** the frontmatter schema now has optional `how:` and
`useCase:` fields, and the generator prefers them, falling back to
`originalRows` only when a field is absent. New public skills set both fields in
frontmatter (see step 2 below) and never touch `originalRows`. If either field
is missing, the generated row in [`docs/skills.md`](skills.md) shows `-` in that
column; the Modes column is unaffected.

---

## 10. How to add a new skill

1. Copy [`templates/SKILL_TEMPLATE.md`](../templates/SKILL_TEMPLATE.md) to
   `.ai/skills/your-skill-name.md`

2. Fill in the frontmatter. The template lists the required fields with their
   allowed values; add `how` and `useCase` for a public skill. These are the
   ones a skill needs:

   ```yaml
   ---
   name: your-skill-name
   description: One clear sentence describing what the skill does.
   summary: What the `/` menu shows # public skills; at most 80 characters with the category
   category: Planning # public skills; the menu heading
   audience: [developer] # public skills: developer, pm, designer, qa, admin, hr
   cost: ~500 tokens # the file's size in bytes divided by 4
   modes: [read-only] # add write if it edits files; add mcp if it calls MCP tools
   surface: public # or internal if it is support infrastructure
   phase: build # an orchestrator sets `spans` (a list of phases) instead
   kind: skill # skill | orchestrator | policy | report
   domain: eng # eng | product | hiring | shared
   ownership:
     drive: human # human | ai | human-ai
     approve: none # human | ai | none
   targets: [local, subscription, api]
   minModelClass: mid # small | mid | large
   how: One sentence for the "How it works" column. # public skills
   useCase: One sentence for the "Use Case" column. # public skills
   ---
   ```

3. Write the skill body. The first section after the title should be
   `## Runtime modes` — one or two sentences, no brand names.

4. Regenerate the registry:

   ```bash
   npm run generate:registry
   ```

5. Verify everything:

   ```bash
   npm run validate:skills
   ```

   This will catch missing fields, wrong formats, and any drift between the
   frontmatter and the committed skills table and index.

6. Commit the skill file and every regenerated file in one atomic commit.
