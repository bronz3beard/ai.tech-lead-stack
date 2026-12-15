# Which skills fit your local model (and how to tune it)

[← Back to the README](../README.md) ·
[Configuration](configuration.md#local-execution-tier)

> **Read this first.** Every skill carries a `minModelClass` floor: `small`,
> `mid` or `large`. The floors that ship with the toolbox are **our estimate**,
> made from how long and how many-stepped a skill is. They were **not measured**
> on every model, so they are a starting point. **You are expected to adjust
> them to the models you can run.** A floor that is too high hides a skill your
> model could run well. A floor that is too low offers a skill your model will
> run badly. This page explains what the floors do, which ones ship, and how to
> change one for yourself with one line in your settings file
> ([`LOCAL_SKILL_CLASS_OVERRIDES`](#change-it-for-you-only-local_skill_class_overrides)).

## What a floor does

`minModelClass` is the smallest class of model that can run the skill well. It
is compared with your `LOCAL_MODEL_CLASS` setting
([what each class means](#the-three-classes)).

```mermaid
flowchart TD
    A["You ask for a plan<br/>(plan_pipeline builds the chain of skills)"] --> B{"Is LOCAL_MODEL_CLASS set?"}
    B -- "No" --> C["No skill is left out for model size"]
    B -- "Yes" --> X["The skill's floor is your<br/>LOCAL_SKILL_CLASS_OVERRIDES entry if you set one,<br/>otherwise the minModelClass in its file"]
    X --> D{"Is that floor<br/>at or below your class?"}
    D -- "Yes" --> E["Skill is offered in the chain"]
    D -- "No" --> F["Skill is left out of the chain<br/>and the plan says so"]
    G["You run a skill by name<br/>(for example /tls:pr-automator)"] --> H["Always runs. No floor is checked."]
```

Three things follow from the picture:

1. **The floor only filters the planned chain.** `plan_pipeline` is the only
   code that reads it. A skill you run by name is never blocked, whatever its
   floor, so you can always try a skill your class does not list.
2. **Unset means no filtering.** With `LOCAL_MODEL_CLASS` unset, nothing is left
   out and every skill is offered, including ones your model may not handle.
3. **`targets` is a separate gate.** A skill whose `targets` do not include
   `local` is not a local skill at all, whatever your model. See
   [Skills that are not local](#skills-that-are-not-local).

## The three classes

| Class   | Size                 | Set `LOCAL_MODEL_CLASS` to |
| :------ | :------------------- | :------------------------- |
| `small` | under 10B parameters | `small`                    |
| `mid`   | 10B to 35B           | `mid`                      |
| `large` | over 35B             | `large`                    |

`LOCAL_MODEL_CLASS` is one setting for the whole machine. Set it to the class of
the model you actually serve. To see a model's size, run `ollama show <name>`.
It must be exactly `small`, `mid` or `large` (capitals are fine). Any other
value, such as `medium`, makes `plan_pipeline` return an error naming the
setting, instead of quietly hiding every skill as it did before 2026-12-12.

### Example: the models on the author's machine

This is the author's `ollama ls`, sorted into classes. Size comes from the
measured table in [Aristotle on a local model](aristotle-local-models.md) where
the model was tested, otherwise from the model's name. Confirm yours with
`ollama show`.

| Model                     | Size             | Class   | Source of the size            |
| :------------------------ | :--------------- | :------ | :---------------------------- |
| `qwen3.5:4b`              | about 4B         | `small` | name                          |
| `gemma4:12b`              | about 12B        | `mid`   | name                          |
| `inkling-2-mini`          | 26.4B            | `mid`   | measured                      |
| `qwen3.8:27b`             | 27.8B            | `mid`   | measured                      |
| `gemma4:31b`              | 31.7B            | `mid`   | measured                      |
| `qwen3.6:35b-a3b`         | about 35B in all | `mid`   | name (a mixture of experts)   |
| `gpt-oss:120b`            | 116.8B           | `large` | measured                      |
| `nomic-embed-text:latest` | n/a              | none    | an embedding model, no skills |

Consequences on that machine:

- The only `large` model is `gpt-oss:120b`. The skills with a `large` floor
  appear only when you serve it.
- The only `small` model is `qwen3.5:4b`. Among the 51 skills in the graph, the
  30 `small` skills are the only ones whose floor it meets.
- `gemma4:31b` with thinking off is the model the Aristotle test found best for
  a local `mid` skill.

## The floors that ship today

Counted on 2026-12-15 from `.ai/skills.graph.json`, which lists the 51 skills in
`.ai/skills` (one is the test fixture `dummy-skill.md`): **30 `small`, 13 `mid`
and 8 `large`**. Six of the 51 are not local at all
([listed below](#skills-that-are-not-local)). The `pm-*` and `hr-*` skills are
not in that graph, so `plan_pipeline` never filters them. Their frontmatter says
`small`.

### `large` (needs a model over 35B)

| Skill                       | Why this high                                                   |
| :-------------------------- | :-------------------------------------------------------------- |
| `planning-expert`           | Long (~6000 tokens), plans across many files                    |
| `vertical-slice-decomposer` | Long (~5500 tokens), decomposes into many slices                |
| `feature-orchestrator`      | Orchestrator that chains several skills (made local 2026-12-12) |
| `mission-architect`         | Orchestrator that chains several skills (made local 2026-12-12) |
| `mission-control`           | Orchestrator that chains several skills (made local 2026-12-12) |

The other three `large` skills (`dev-team-orchestrator`, `dev-team-sub-max`,
`dev-team-sub-pro`) are not local (see below). The three orchestrators above
have a `large` floor from the toolbox authors. Like every floor, it is an
estimate, and you can override it.

### `mid` (needs a model of 10B to 35B)

| Skill                       | Cost (tokens) | Raised from `small`?                            |
| :-------------------------- | :------------ | :---------------------------------------------- |
| `aristotle-maieutic-engine` | ~5500         | no, measured                                    |
| `pr-automator`              | ~6650         | **yes (2026-12-12)**                            |
| `solutioning-facilitator`   | ~3750         | **yes**                                         |
| `design-system-review`      | ~3400         | **yes**                                         |
| `ai-impact-baseline`        | ~3200         | **yes**                                         |
| `weekly-leadership-report`  | ~2400         | **yes**                                         |
| `show-it`                   | ~2400         | **yes**                                         |
| `qa-handover-generator`     | ~2100         | **yes**                                         |
| `planning-expert-quick`     | ~2000         | **yes**                                         |
| `handover-prepare`          | ~1650         | no                                              |
| `handover-resume`           | ~1500         | no                                              |
| `project-resume`            | ~1700         | no                                              |
| `show-it-deep`              | ~2650         | no (local since 2026-12-12; see the note below) |

`show-it-deep` has a second requirement besides model size. It needs a shell,
Node.js 18+ and `archify` installed separately, and it uses about 30,000 tokens
when `archify` needs repairs. A local model with a small context window can fail
on that even when its class is right. Use `show-it` if that happens.

### How the eight raises were chosen, and what that does not prove

The eight "yes" rows were raised because each is long (2000 tokens or more) and
has several dependent steps, which a 4B model tends to drop. That is a
**judgement from size, not a test**. Only Aristotle has been run against local
models with a score ([results](aristotle-local-models.md)). If you find that a
`mid` skill works well on your `small` model, lower it (next section).

### Everything else is `small`

All other skills are `small`, and so is every `pm-*` and `hr-*` skill.

To print the live list on your copy, which is the authority if this page has
drifted (`.ai/skills` only):

```bash
jq -r '.nodes[] | "\(.minModelClass)\t\(.name)\t\(.targets|join(","))"' .ai/skills.graph.json | sort
```

## Skills that are not local

These carry no `local` in `targets`, so no model size makes them local. Use the
local counterpart instead.

| Skill                                                           | Why it is not local                                                 | Use instead            |
| :-------------------------------------------------------------- | :------------------------------------------------------------------ | :--------------------- |
| `reflexion-loop`                                                | Needs two vendors' API keys (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`) | `reflexion-loop-local` |
| `reflexion-loop-sub-max`, `reflexion-loop-sub-pro`              | Verify with a second vendor on a subscription                       | `reflexion-loop-local` |
| `dev-team-orchestrator`, `dev-team-sub-max`, `dev-team-sub-pro` | Need the API loop, a second vendor or git worktree lanes            | `dev-team-local`       |

## How to change a floor

Decide first which way you are going.

| What you see on your model                                          | Do this                                        |
| :------------------------------------------------------------------ | :--------------------------------------------- |
| A skill you need is left out of the chain, but runs well when named | **Lower** its floor                            |
| A skill is offered, but drops steps, ignores its format or loops    | **Raise** its floor                            |
| Many skills are left out because your class is `small`              | Serve a bigger model instead of editing floors |

### Change it for you only: `LOCAL_SKILL_CLASS_OVERRIDES`

This works the same with a clone and with `npx`. Add one line to your settings
file, next to `LOCAL_MODEL_CLASS`: the `.env` at the top of the repository if
you cloned it, or `~/.tech-lead-stack/.env` if you installed with `npx`:

```bash
LOCAL_MODEL_CLASS="mid"
LOCAL_SKILL_CLASS_OVERRIDES="pr-automator=small,planning-expert=mid"
```

That says: on this machine, treat `pr-automator` as a `small` skill (it was
`mid`) and `planning-expert` as a `mid` skill (it was `large`). Nothing else
changes.

| Rule                      | Detail                                                                                                                                                                                                    |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format                    | `skill=class` pairs separated by commas. Spaces and capitals in the class are fine. The skill is its `name` in the frontmatter.                                                                           |
| Classes                   | `small`, `mid` or `large`. You can go up or down.                                                                                                                                                         |
| Which skills              | The 51 skills in `.ai/skills`. The `pm-*` and `hr-*` skills are never filtered, so naming one is an error.                                                                                                |
| Needs `LOCAL_MODEL_CLASS` | With `LOCAL_MODEL_CLASS` unset, nothing is filtered, so an override changes nothing.                                                                                                                      |
| Mistakes are errors       | A bad pair, an unknown class or a skill name that does not exist makes `plan_pipeline` return `Error: LOCAL_SKILL_CLASS_OVERRIDES: ...` and no plan, until you fix the line. It is never ignored quietly. |
| Restart                   | Restart your editor or terminal agent so the MCP server reads the new line.                                                                                                                               |
| Survives upgrades         | It lives in your settings file, not in a skill file, so a toolbox upgrade does not overwrite it.                                                                                                          |
| Skills run by name        | Not affected. They were never checked against a floor.                                                                                                                                                    |

To see what is in effect, print the shipped floors (command above), then apply
your overrides on top.

### Change it for everyone (a clone, then a pull request)

Use this when your finding should become the shipped floor, for example because
you tested a skill on a `small` model and it passed.

1. Run the skill by name on your model, on a real task. Do not judge it from one
   short question. A skill passes when it finishes every step, keeps its output
   format, and cites the evidence it was asked for.
2. Change one line in the skill's frontmatter in `.ai/skills/` (or
   `.ai/pm-skills/`, `.ai/hr-skills/`):

   ```yaml
   minModelClass: small # small | mid | large
   ```

3. Regenerate the files that carry it, and check. The generator writes
   unformatted JSON, so the `prettier` line keeps the diff to your one change:

   ```bash
   pnpm run generate:registry
   pnpm exec prettier --write .ai/skills.graph.json .ai/agent-surfaces.json
   pnpm run validate:skills
   ```

4. Restart your editor or terminal agent so the MCP server rereads the graph.

Keep the three values exactly `small`, `mid` or `large`. Any other value fails
`validate:skills`. There is no maximum: the schema has only a floor, and an
unknown key such as `maxModelClass` is rejected.

### Before you share a change

Floors are shared. If you lower one because it works on your `gemma4:12b`, say
which model and which task in the pull request. A floor is a promise to every
other user that a model of that class can run the skill. An override in your own
settings file carries no such promise, so it is the safer first step: try it
there, and change the shipped floor only once it has held up.

## Related

- [Configuration: local execution tier](configuration.md#local-execution-tier):
  the settings.
- [Aristotle on a local model](aristotle-local-models.md): the one skill with a
  measured model recommendation.
- [Execution tiers](tiers.md): which tier to pick.
- [ADR 0003](decisions/0003-execution-targets.md): why `targets` and
  `minModelClass` exist.
- [Skill frontmatter contract](skill-readiness.md): the full field list.
