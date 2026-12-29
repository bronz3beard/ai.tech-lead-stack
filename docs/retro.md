# Retro: a propose-only retrospective

[← Back to the README](../README.md)

`retro` looks back at one finished run and proposes at most five changes to the
agent environment (a check, a reviewer rule, a skill edit), each with evidence.
You approve each one yourself, in your own terminal. Approved items become issue
drafts in `.dev-team/inbox.md`. The digest and the proposals stay in
`.dev-team/retro/`, which git must ignore.

![The retro flow: digest, passes, assemble, then your gate](images/retro-flow.svg)

_Source: `.ai/skills/retro.md`,
[`scripts/retro-digest.mjs`](../scripts/retro-digest.mjs),
[`packages/core/scripts/retro-validate.ts`](../packages/core/scripts/retro-validate.ts),
[`packages/core/scripts/retro-gate.ts`](../packages/core/scripts/retro-gate.ts)._

## Starting it

Only you start a retro: `/tls:retro <run-path> --kind <loop-out|dev-team|plan>`.
No skill, pipeline or schedule starts it, and it never reads an earlier
proposals file or inbox draft as evidence. It works on any finished run: a
dev-team run, a reflexion loop (`loop-out`), or a plan or plan-quick output.

For a plan run, also give the git ref the work started from:
`/tls:retro <plan-path> --kind plan --changed-from <ref>`. The digest compares
the files the plan named with the files changed since that ref. Without it there
is no planned-vs-actual data, and plan quality has no signal.

## The digest and the two modes

[`scripts/retro-digest.mjs`](../scripts/retro-digest.mjs) reads the run and
prints a deterministic JSON digest. It is plain Node: no model and no network (a
test walks its imports and runs it under a network tripwire). Its rules also
turn known patterns, such as a review that needed more than two rounds, into
candidates without a model.

The model class picks the mode, and the digest prints it on stderr:

| Class                   | Mode          | What runs                                                  |
| ----------------------- | ------------- | ---------------------------------------------------------- |
| `small`                 | `script-only` | No model text: the proposals are the rule candidates only. |
| `mid`, `large` or unset | `full`        | One model pass per category, then the same assembly.       |

The class comes from `--model-class`, else `LOCAL_MODEL_CLASS` in the
environment, the stack's `.env` or `~/.tech-lead-stack/.env`.

## One pass per category

In `full` mode the skill runs one fresh, tool-free pass for each category the
digest has signal for (gate friction, plan quality, automated checks, reviewer
rules, handoff; navigation, tool economy and steering diet need a transcript
adapter that does not exist yet). Each pass sees only that category's digest and
returns at most three items. `retro-validate pass` checks each answer with zod;
an invalid answer gets one retry with the errors, then that category is skipped
and named.

**The context bound.** Every digest is capped at 8000 UTF-8 bytes. A tokenizer
never makes a token from less than one byte, so a pass reads at most 8000 tokens
of digest on any model (plus the skill text and the chat template).

`retro-validate assemble` then keeps at most five items, mechanical ones first,
in a fixed order.

## Your gate

The skill gives you a command; it never runs it:

```bash
./.ai/rtk-run run retro-gate .dev-team/retro/proposals/proposals.json
```

Run it in a terminal you opened yourself. It refuses without a terminal (exit
3), and refuses any file that is outside `.dev-team/`, reached through a
symlink, or not ignored by git. For each item it shows the exact issue draft and
waits for a typed `approve`, `reject` or `skip`. A title already in the inbox is
skipped. Approved drafts are appended once, at the end, under
`## retro <date> <runId>`; Ctrl-D stops it with nothing written. You file the
drafts you want with `gh issue create`; retro never runs `gh`.

**Residual risk.** An agent with shell access could allocate a terminal, or
import the draft renderer, and write a draft without you. In propose-only mode
the worst outcome is an unapproved draft in an ignored file that nothing files.
Close the shared-terminal case with a deny rule in your agent's settings, as you
do for `git add` and `git commit`:

```text
Bash(*retro-gate*)
```

## What is written, and what is not

| Written                                                   | Not written                 |
| --------------------------------------------------------- | --------------------------- |
| `.dev-team/retro/digest.json`                             | Anything tracked by git     |
| `.dev-team/retro/proposals/*.json` (passes and proposals) | Any issue, label or comment |
| Approved drafts appended to `.dev-team/inbox.md`          | Any ledger or memory store  |

The digest holds pointers (file names, counts, verdicts), not run content.

## Privacy

On a private project, run retro on a local model: it targets `local` and needs
only the `small` class, so the run content never leaves your machine. The
scripts themselves make no network calls on any tier.

## Limits

- **npm installs.** The digest, the validator and the gate are not in the npm
  package: they need a clone of the toolbox. In a project set up from npm, the
  skill says "digest not available" and stops.
- **Not in `plan_pipeline`.** `plan_pipeline` builds agent-run chains and does
  not walk the `maintain` phase. Retro is started by a human, so it is listed by
  `list_skills` but never put into a chain.
- **No judge.** Nothing a model says gates anything: you approve every item.

## Measured runs

One run each on the synthetic fixture `loop-run-a` (three categories with
signal), ollama 0.40.19, 2026-12-13. This is a run, not a benchmark.

| Model                             | Class, mode        | Seconds per pass | Valid first try | Items                      |
| --------------------------------- | ------------------ | ---------------- | --------------- | -------------------------- |
| `gpt-oss:120b` (`--hidethinking`) | large, full        | 10, 12, 14       | 3 of 3          | 1, 3, 2                    |
| `gemma4:31b` (`--think=false`)    | mid, full          | 6, 6, 3          | 3 of 3          | 1, 1, 0                    |
| none                              | small, script-only | –                | –               | 1 rule item, no model text |

Before the skill showed the item shape, the same run was valid first try in 1 of
3 passes on `gpt-oss:120b` and 2 of 3 on `gemma4:31b`: with no candidate in a
category's digest to copy, both models guessed the field names.

**Valid is not the same as correct.** The digest holds counts, not the review
text, yet `gpt-oss:120b` named specific defects and CI commands that are not in
it. That is why every item goes through your gate.
