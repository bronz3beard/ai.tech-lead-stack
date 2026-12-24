# AI Impact Baseline - Architecture Design

> Design for the `ai-impact-baseline` skill: the same engineering metrics before
> and after AI entered a codebase, explained visually. Produced with
> `feature-design-assistant`; implemented in the same change.

## 🎯 Verification Gates Context

**1. Core Goal:** New functionality. Answer "what changed since we adopted AI?"
from the repository's own history, for any git host, with GitHub adding
pull-request, issue, CI and release metrics. Pause and ask the user for the
adoption date or range when the history cannot prove it. **2. Success Metric:**
(a) on a repo with an AI co-author trailer the cutoff is found without a
question; (b) on a repo without one the collector exits `20` and the skill asks
exactly one question; (c) both windows are the same length and a user-supplied
range is excluded from both; (d) every delta in the output carries before,
after, relative change and a direction reading, and a window under the minimum
sample is labelled anecdotal; (e) the skill is installed to every IDE adapter
through the generated surface index. **3. Scope/Timeline:** Small (one day).
**4. Architectural Layers:** Script
([`scripts/ai-impact-baseline.mjs`](../../scripts/ai-impact-baseline.mjs), pure
functions plus a thin CLI), Skill (`.ai/skills/ai-impact-baseline.md` +
`.agents/workflows/ai-impact-baseline.md`), Surfaces (generated registry files).

## 🛠 Strategic Design Process

### Phase 1: Contextual Exploration

- A commit or pull request counts as "AI-assisted" when it carries at least one
  of three signals: a `Co-authored-by` trailer naming an AI tool, a "Generated
  with" body marker, or an AI agent as author. Windows are compared on medians
  and p75 with a minimum sample of 5. The three regexes live in the script,
  because it must run with zero dependencies inside any linked project.
- `show-it` owns the visual contract (mermaid, markdown, script-free static
  HTML, no installs). The new skill `requires` it rather than restating it.
- `visual-verifier.mjs` sets the script convention: JSON manifest on stdout,
  logs on stderr, exported pure functions tested with `node --test`.
- `rtk-run.sh` executes stack tools from the linked project's working directory,
  so the collector defaults to analysing `process.cwd()`.

### Phase 2: Approach Exploration (The Fork)

- **Option A (The G-Stack Way, chosen):** a deterministic collector script plus
  a skill that orchestrates, pauses on an unknown cutoff, qualifies the result
  and renders it through `show-it`. JSON is the contract for anyone who wants
  their own visual. No new dependencies.
- **Option B (The Fast Way):** a prompt-only skill that runs `gh` and `git` by
  hand. Rejected: pagination and cohort maths done ad hoc per run are
  non-reproducible and token-expensive.

### Phase 3: Architectural Presentation

1. **The Data Model:** `report.json` with `cutoff` (start, end, source,
   detected), `windows` (days, before, after), `git.before/after`,
   `github.before/after`, `deltas.*` (before, after, absolute, relative,
   direction, favourable) and `series.weekly`.
2. **The Logic:** pure functions `parseGitLog`, `detectFirstAiCommit`,
   `splitWindows`, `commitStats`, `prStats`, `issueStats`, `ciStats`,
   `releaseStats`, `buildDeltas`, `renderMarkdown`; `gh api` reads behind a
   capability check (GitHub origin and signed-in CLI); no other host API.
3. **The Interface:** CLI flags `--cutoff`, `--cutoff-end`, `--window-days`,
   `--branch`, `--out-dir`, `--no-github`, `--detect-only`; exit codes `0`, `2`,
   `20` (ask the user), `30`. Registered as the `ai-impact-baseline` rtk tool.
   The skill is a `report` in the `scale` phase that emits `evidence`.
4. **The Proof:**
   [`scripts/__tests__/ai-impact-baseline.test.mjs`](../../scripts/__tests__/ai-impact-baseline.test.mjs)
   covers parsing, signal detection, window maths (equal length, excluded range,
   refusal on missing history), every stats function, deltas and rendering.

## 🔍 Critical Patterns

- **YAGNI:** no Bitbucket or GitLab API; the skill says so instead of
  improvising. No charting dependency; `show-it` already renders everywhere.
- **Honest readings:** only rates and times get a "better/worse" reading; raw
  volumes stay neutral, and nothing is shown as favourable below the minimum
  sample.

## 📦 Implementation Tasks

| #   | Task                                           | Files                                                                                                                                                                            |
| --- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Collector script with pure functions and tests | [`scripts/ai-impact-baseline.mjs`](../../scripts/ai-impact-baseline.mjs), [`scripts/__tests__/ai-impact-baseline.test.mjs`](../../scripts/__tests__/ai-impact-baseline.test.mjs) |
| 2   | Skill and workflow launcher                    | `.ai/skills/ai-impact-baseline.md`, `.agents/workflows/ai-impact-baseline.md`                                                                                                    |
| 3   | Tool registration                              | `package.json` (`rtk.tools`)                                                                                                                                                     |
| 4   | Docs and generated registry                    | [`docs/workflows.md`](../workflows.md), `README.md`, `npm run generate:registry` outputs                                                                                         |
| 5   | Posture snapshots                              | `packages/core/src/__tests__/__snapshots__/*.snap`                                                                                                                               |
