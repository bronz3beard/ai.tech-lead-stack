# 🧪 CI/CD

[← Back to the README](../README.md)

This repository uses **GitHub Actions** to validate (items 1-4 run in
`.github/workflows/ci.yml` on pushes and pull requests to `main`):

1. **Skill Integrity**: Ensures all `.md` files in `.ai/skills/`,
   `.ai/pm-skills/` and `.ai/hr-skills/` have valid YAML frontmatter that
   matches the skill contract
   ([`packages/core/src/lib/skills/frontmatter-schema.ts`](../packages/core/src/lib/skills/frontmatter-schema.ts)).
   Every skill must declare `minModelClass`, and an unknown key fails, so
   client-specific fields such as `model`, `tools` or `effort` cannot tie a
   skill to one client.
2. **Markdown Linting**: Prevents malformed instructions that could confuse
   agents.
3. **Formatting and generated files**: Prettier (`format:check`), the skill
   graph and registry (`generate:registry --check`) and the AI setup prompt
   (`check:agent-setup`).
4. **Code**: the hooks (`validate:hooks`), types (`check-types`), tests
   (`pnpm test`, `test:scripts`) and the build.
5. **Pull Request Description**: Fails a pull request whose `## Merging` section
   does not state the merge order and the conflicts, or that names no issue: a
   closing keyword such as `Closes #12`, or a `## Related issues` item with an
   issue or `none` (`.github/workflows/pr-description.yml`,
   [`scripts/check-pr-merging.mjs`](../scripts/check-pr-merging.mjs)).
   Dependabot's pull requests and the release pull request are let through,
   known by their author. The check runs the script from `main`, not from the
   pull request, so a pull request cannot change the check it must pass.

The pre-commit hook runs the skill check of item 1 on the staged files of the
same three folders. Script permissions are checked by the hook, not CI:
lint-staged runs [`scripts/validate-scripts.sh`](../scripts/validate-scripts.sh)
on staged `scripts/*` files.

Other workflows: `control-ladder.yml` (see
[the control ladder](control-ladder.md)), `codeql.yml` and `scorecard.yml`
(security scans), `release-please.yml` and `release.yml` (see
[releasing](releasing.md)), `evaluator-calibration.yml`,
`reflexion-issue-runner.yml` and `skill-quality.yml` (see below).

## Skill quality evaluation

The `skill-quality.yml` workflow gives every skill a second kind of feedback:
whether its instructions are clear and complete enough for an agent to use. It
is an improvement signal, not another pass/fail gate. A low score does not stop
a pull request. It records the specific improvements in one reusable GitHub
issue instead. A broken evaluation is different: if the evaluator cannot produce
a complete, readable report, CI fails so that the problem is not hidden.

This checks the written skills without calling an AI model. It is useful because
the ordinary CI checks already verify that skill files have valid structure and
that the repository's own rules hold. They do not measure whether an instruction
is discoverable, whether it gives examples, or whether it explains how to handle
failures. Those are exactly the kind of improvements that can linger without
breaking a test. The evaluation makes them visible alongside the change and
keeps a historical record of the remaining work.

### What the workflow does

The repository's skills are single Markdown files with frontmatter tailored to
this project. Every source file also starts with `tls-guard` comment lines
inside its frontmatter; those are agent instructions, not YAML data, so the
workflow drops them in the temporary copy. The quality evaluator expects a
standard skill folder containing `SKILL.md`. The workflow therefore makes
temporary copies in `.tmp/skill-quality/` (gitignored) and gives each copy the
standard fields it needs. It preserves the skill name, description,
instructions, source location, maintainers, and useful category, domain, and
phase tags. It does not rewrite or remove any of the custom routing fields in
the source skills, and it never moves source Markdown into references. The
temporary copies are local working files and are not committed.

```mermaid
flowchart LR
  source["Source skills<br/>single Markdown files"]
  adapt["Temporary standard skills<br/>copies in .tmp, sources unchanged"]
  evaluate["Offline quality evaluation<br/>no model calls or API key"]
  report["JSON, Markdown, and badge reports<br/>workflow summary and artifacts"]
  issue{"Medium findings or skills below<br/>the improvement threshold?"}
  record["Create or update one<br/>improvement issue on main"]
  badge["Publish the Collection Average<br/>badge JSON on main"]
  done["No issue needed<br/>the check still does not block"]

  source --> adapt --> evaluate --> report --> issue
  issue -->|yes, trusted main run| record
  issue -->|no| done
  report --> badge
  issue -.->|pull request| summary["Show the result in CI<br/>without opening an issue"]
```

The evaluator runs its offline quality check with version `1.5.0` pinned and
Python 3.13. It needs no API key and makes no model calls. The command uses a
minimum score of `0` because that tells the evaluator to produce its report
without failing on a low score. The repository then applies its own improvement
threshold in
[`scripts/process-skill-quality.mjs`](../scripts/process-skill-quality.mjs); the
default is `70`, and a repository administrator can change it with the
`SKILL_QUALITY_MIN_SCORE` Actions variable. Keeping these two thresholds
separate prevents a tool setting from accidentally turning an informational
report into a merge blocker.

The report processor checks the evaluator version, the report-only setting, the
skill count, the scores, the scan-completeness result, and the evaluator error
count. Missing reports, incomplete scans, and evaluator errors fail the
workflow. Scores below the improvement threshold do not.

### Collection Average

The headline number is the **Collection Average**: the arithmetic mean of the
per-skill `overall_score` values across every evaluated skill, written as an
explicit percentage with the skill count, for example `79.0% (67 skills)`.

```
Collection Average = sum(per-skill overall_score) / number of evaluated skills
```

The evaluator's report also carries a separate `quality.overall_score` field.
This workflow does **not** use that field for the badge or call it an average;
[`scripts/process-skill-quality.mjs`](../scripts/process-skill-quality.mjs)
computes the mean itself from the per-skill scores so the definition is explicit
and covered by tests. The README badge reads the tracked
`.github/badges/skill-quality.json` endpoint through Shields and is labelled
"skill quality collection average".

### Issues and badge publishing

Pull requests run the evaluation with read-only repository permissions and
publish the reports as workflow artifacts. They never create or update issues
and never hold write permission.

Only a trusted run on `main` (a push to `main` or a manual dispatch from `main`)
can create or update the single **Skill quality improvements** issue, and only
when there is something actionable: at least one medium-severity finding or at
least one skill below the improvement threshold. The issue lists each medium
finding with its skill, check, message and suggestion, plus grouped low-severity
counts per skill. If there are no actionable findings, no new issue is created.
The workflow uses the existing `enhancement` label and reopens a matching closed
issue when new improvements need recording. It does not use
`pull_request_target`, which would expose a write token to untrusted
pull-request code.

On the same trusted main runs, a separate `publish-badge` job checks out trusted
`main`, holds `contents:write` only for that job, regenerates the badge JSON
from the validated report, and commits and pushes it when it changed. This
refreshes the README endpoint after merge. Main runs are serialized through the
workflow's concurrency group so two runs cannot publish or update the same issue
at once.

To run the same evaluation locally, install the pinned evaluator with `uv`, then
run:

```bash
node scripts/prepare-skill-quality.mjs
uv tool run --python 3.13 --from 'skillevaluator==1.5.0' \
  skillevaluator quality-check .tmp/skill-quality/skills \
  --min-score 0 --report json,markdown,badge \
  --output-dir .tmp/skill-quality/reports
node scripts/process-skill-quality.mjs
```

The processor writes `.tmp/skill-quality/summary.md`,
`.tmp/skill-quality/improvement-issue.md` and `.tmp/skill-quality/badge.json`.
Set `SKILL_QUALITY_MIN_SCORE` to use a different local improvement threshold.
The full Tier 1 security evaluation is not part of this workflow: the temporary
standard skill copies do not preserve all of the references needed for a
reliable full security scan, so this check must not be described as complete
security validation. Source-quality scores are kept separate from runtime
payload budgets (the `cost` fields in skill frontmatter); this workflow reads
only the quality scores. The existing CodeQL and OpenSSF workflows remain the
security checks.

## Text guards

`test:scripts` also runs guards that scan the repository's text. Each has an
allowlist in
[`scripts/__tests__/guard-allowlists.json`](../scripts/__tests__/guard-allowlists.json):
guard, file, term, then the reason. A guard fails when a file not on its list
has a term, and when a listed file no longer has it: delete the entry when you
clean the file.

- **`skill-text-guards`**: no hand-written file in `.ai/` or `.agents/` may send
  an agent to a web address or service of the toolbox's own.
- **`toolbox-only`**: every file is about the toolbox only. Code that moved to
  its own repository may not come back, in code, config, docs or comments.
- **`repo-owner-literals`**: outside the changelog, the design records and the
  lock file, no file may name an outside project, a person or a personal home
  folder, and no launcher may fix one model vendor.
- **`docs-terms`**: the docs (not the design and decision records) may not keep
  a term the toolbox has retired: a renamed tool, a replaced flag, a removed
  skill or a gateway's name.
- **`ki-old-folder`**: no code may name Antigravity's own knowledge folder,
  except the copy of old knowledge items and `doctor`.

`launcher-coverage` checks that no launcher instruction is lost:
[`scripts/__tests__/fixtures/launcher-baseline.json`](../scripts/__tests__/fixtures/launcher-baseline.json)
records every launcher line, and each must be in the launcher's skill, on the
boilerplate list (with a reason) or on "not yet moved", a list that can only
shrink. A hand-written launcher must also have exactly the lines the baseline
records: change a launcher and the test asks you to update the baseline and
decide where the line goes; a repeated line or a changed order counts as a
change. Launchers named under `generated` are stubs and are not compared, and a
launcher can be named there only when none of its lines is still on "not yet
moved". `node scripts/launcher-lines.mjs` prints the lines of today's
hand-written launchers that no skill holds; it skips the stubs named under
`generated`.

## Cases for the prompts

`pnpm test` also checks the cases in
[`packages/core/scripts/prompt-eval/cases/`](../packages/core/scripts/prompt-eval/cases).
Each case tests one rule of an HR or PM prompt: an input, what an answer must
say and must not say, and sample answers, good and bad. The test shows that
every good answer passes and every bad one fails, so it needs no model and no
key. It does not show how a model answers: `pnpm run prompt:eval` does.

The checks are patterns over words. They can tell whether an answer names the
right facts and avoids banned ones, but not whether a sentence as a whole makes
sense, so read the answer before you trust a surprising result. When a pattern
judges an answer wrongly, add that answer to the case's `good` or `bad` list
first, then change the pattern.

## Run the evals with a key, with Ollama, or not at all

An eval sends the cases to a real model. It is optional, and no pull request
runs it. Only `reflexion:eval` also runs by itself,
[once a week](../defect-library/README.md#8-the-weekly-job-evaluator-calibration).

```bash
pnpm run prompt:eval                                         # every prompt
pnpm run prompt:eval --prompt hr-jd-drafter                  # one prompt
pnpm run prompt:eval --prompt hr-jd-drafter --model <name>   # on this model
pnpm run critic:eval                                         # the reflexion critic
pnpm run critic:eval --model <name>                          # on this model
pnpm run critic:eval --runs 1                                # once per plan, not three times
pnpm run reflexion:eval                                      # the critic on the defect library
```

`prompt:eval` sends each case with the prompt as system text and prints `PASS`
or `FAIL`. Under a `FAIL` it shows the rule and the whole answer, so you can see
whether the prompt is weak, the answer is wrong, or the check refuses a right
answer. It ends with exit code 1 when a case failed.

`critic:eval` asks the critic of the reflexion loop about sixteen plans in
[`defect-library/plans/`](../defect-library/plans) and compares its answers with
the right ones. It asks about each plan three times (`--runs <n>` changes that),
because a critic can change its mind; a plan it judged wrongly once counts as
wrong. **With a key that is 48 paid calls to Claude**, where it was ten before,
and `--runs 1` makes it sixteen; it asks no other cloud model. It prints the
number of calls before the first one.

A plan counts as accepted when the loop would accept it: the critic says yes, or
its score is 8 or more. Records made with version 3.2.1 or older counted only
the yes, so a plan the loop accepts could stand there as refused.

It then says how many plans it got right and gives:

- **TPR and TNR**: the share of good plans it let pass and of bad ones it
  refused. Beside them stand the false rejects (good plans it refused) and the
  false accepts (bad plans it let pass), in percent.
- **Agreement**: for how many plans it said the same in every run. Runs in a row
  can agree while a later measurement does not.
- **The rates on held-out plans** (DL-013 to DL-018), apart from the others.
  Nobody may tune the critic's instructions on these six, so they show whether
  it is good at plans in general or only at the ones it was tuned on.

It writes one row per plan and run to
`defect-library/critic-labels/<model>.jsonl` and names the model in
[`.ai/judge-calibration.json`](../.ai/judge-calibration.json), which
[eval-harness](eval-harness.md) reads. Never edit those two by hand: a test in
CI fails when a record has no labels file, names a plan that is not there, or
has rates that prove nothing. A result holds for the model it names and says
nothing about another one. Sixteen plans is a small sample, and it measures the
critic, not the texts the loop writes.

`reflexion:eval` checks every plan's frontmatter before it asks a model: a
broken one gives exit code 1 and no call. An answer that is not a critique is
asked for once more, from the same model, and then fails that plan (exit code
1). A model that cannot be asked leaves the plan "not graded" (exit code 0).

A local model answers all of them with thinking off.

[`packages/core/scripts/eval-model.ts`](../packages/core/scripts/eval-model.ts)
chooses the model:

| On this computer                                                                                                | What happens                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An API key is set (for `critic:eval`, only `ANTHROPIC_API_KEY`; for `reflexion:eval`, that or `GEMINI_API_KEY`) | The cloud model is used, and Ollama is never called. This costs money.                                                                                                |
| No key, Ollama is there                                                                                         | A warning, then the local model with the most parameters. It is loaded if needed, which can take minutes; when it does not load, the next one is tried. This is free. |
| No key, no Ollama                                                                                               | Two warnings. Nothing is measured, and that is not an error.                                                                                                          |
| `--model <name>`                                                                                                | Exactly that model, even when a key is set. An unknown name lists the choices.                                                                                        |

It never stops a model. It respects `OLLAMA_HOST`, tells the toolbox the
address, name and context length of the local model for that one run, and never
prints a key.

`reflexion:eval` leaves the held-out plans out, and warns when the model that
graded has no record in `.ai/judge-calibration.json`. It is only a warning:
`critic:eval` can measure Claude (the model named in
[`critic-labels.ts`](../packages/core/scripts/critic-labels.ts)) and models in
Ollama, and nobody has to have a key.

## Pro-Tip: The "Profile Locked" Error

If you get an error that the browser profile is "already in use," close your
active Chrome window or create a dedicated Profile for the Agent and update your
`.env` accordingly.

```bash

tech-lead-stack/
├── .ai/
│   ├── agents.md
│   └── skills/
│       ├── code-review-checklist.md
│       ├── planning-expert.md
│       ├── regression-bug-fix.md
│       └── visual-verifier.md (and the other skills)
├── .github/
│   └── workflows/
│       └── ci.yml (and the other workflows above)
├── docs/
├── packages/
│   └── core/ (the MCP server and the command line tool)
├── scripts/
│   ├── autoeval-check.mjs
│   ├── cleanup.sh
│   ├── gh-pr-create.sh
│   └── upload-evidence.mjs (and the other scripts)
├── templates/
│   └── PULL_REQUEST_TEMPLATE.md
├── .env (yours, ignored by git)
├── .env.example
├── .gitignore
├── ONBOARDING.md
├── install.sh
├── package.json
└── README.md

```
