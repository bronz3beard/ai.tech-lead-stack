# eval-harness

`eval-harness` tells you where a JS/TS system that uses AI has **no
deterministic control, eval or harness** around it. A script lists the AI
touchpoints its detectors find (every report lists their known misses), finds
the controls already there, joins the audits' findings by file, and ranks each
missing control by fixed rules, not by a model's opinion. A gap is an unmet
**active** rung of the [control ladder](control-ladder.md) or an unmet LR7 check
(for touchpoints on a local model, a model that may be local, or a small model
named in code), each with a fixed failure mode and the cheapest control that
closes it.

The scripts never call a model, the network or a child process. They read the
target repository and write only under
`<root>/.ai/output/eval-harness/<YYYY-MM-DD>/` (gitignored). The skill
(`/tls:eval-harness`) runs them and, in full mode, lets a model reword the
failure mode of at most five touchpoints' top gaps. The script checks the
answer's shape (one line, no URL, bound to its prompt), not whether the wording
is true.

## Run it

From a linked project: `./.ai/rtk-run run eval-harness run`. In this repository:
`bash scripts/eval-harness.sh run`. The target is the current directory unless
you pass `--root <dir>`. It needs a cloned stack: the npm package ships no
`scripts/` folder, so on an npm-only install the skill stops and says so instead
of building an inventory by hand.

`eval-harness <command> [--root <dir>] [--model-class small|mid|large] [--ladder <path>] [--now <iso datetime>] [--max-bytes <n>]`

| Command                      | Does                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `inventory`                  | Prints the inventory (touchpoints, mode, files not scanned) as JSON.                                           |
| `run`                        | Inventory, controls, sources, graph and scores; writes `graph.json` and `report.md`.                           |
| `summary`                    | Prints the ranked gaps of the latest `graph.json`, at most `--max-bytes` (default 8000).                       |
| `show <touchpointId>`        | Prints one touchpoint with its gaps, controls, checks, linked findings and retro entries, capped the same way. |
| `pass-prompt <touchpointId>` | Full mode: writes the exact model-pass prompt to `passes/<slug>.prompt.txt`.                                   |
| `pass-wrap <touchpointId>`   | Full mode: wraps the model's raw `<slug>.answer.txt` into `<slug>.json`.                                       |
| `merge`                      | Full mode: validates the pass files; when none fails, rewrites `report.md` with them.                          |

Every command prints `mode: script-only` or `mode: full` on stderr (the model
class picks it, below), then checks the ladder before it runs the command.
`--ladder` defaults to the stack's `.ai/control-ladder.json`; `--now` fixes the
run's clock, so the same input and `--now` give byte-identical `graph.json` and
`report.md`.

| Exit | Meaning                                                                                                                                                                                                                                                                                                                               |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Done.                                                                                                                                                                                                                                                                                                                                 |
| `1`  | `merge`: a model pass failed validation. Fix that file once and run `merge` again.                                                                                                                                                                                                                                                    |
| `2`  | Usage or environment: a bad command, flag, model class, `--now` or `--max-bytes`; a ladder that is unreadable, invalid or lacks a rung the required-controls table names; no `graph.json` yet; an unknown touchpoint, or one outside the top five for a pass; a missing answer or pass file; a full-mode command in script-only mode. |
| `3`  | The ladder has no active rung. The owner activates rungs ([control ladder](control-ladder.md)).                                                                                                                                                                                                                                       |
| `41` | The output cannot fit `--max-bytes` even with every droppable list empty.                                                                                                                                                                                                                                                             |

## How it works

```mermaid
flowchart LR
    W["walk.ts<br/>code, prompt, test and manifest files"] --> D["detectors<br/>detect-sdk-calls, detect-other, detect-prompts,<br/>classify-provider, detect-safeguards, blast"]
    D --> I["inventory.ts<br/>touchpoints"]
    I --> C["controls<br/>repo-meta, package-scripts, import-graph,<br/>detect-controls, detect-gates, judge-calibration,<br/>collect-controls"]
    I --> G
    C --> G["graph.ts + graph-joins.ts<br/>scored with scoring.ts, required-controls.ts, gap-text.ts"]
    S["sources.ts + retro-entries.ts<br/>audit findings, ai-impact, retro ledger"] --> G
    G --> J[("graph.json")]
    J --> R["report.ts<br/>report.md"]
    J --> V["views.ts + cap.ts<br/>summary, show"]
    V --> M["model-pass.ts<br/>pass-prompt, pass-wrap, merge"]
    M --> R
```

`run-harness.ts` runs the left side for `run`;
`packages/core/scripts/eval-harness.ts` is the CLI. The library is
`packages/core/src/lib/eval-harness/`.
