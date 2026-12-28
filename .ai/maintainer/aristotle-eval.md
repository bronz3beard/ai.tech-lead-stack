# The Aristotle eval

A test for improving the
[Aristotle skill](../skills/aristotle-maieutic-engine.md), the Socratic tutor.
It is for work on the skill itself: it runs from a clone, is not in the npm
package, and no user guide mentions it.

It plays 16 scripted conversations
([`cases.ts`](../../packages/core/scripts/aristotle/cases.ts)) against a real
model that has been given the skill file and no tools. Then it grades every
reply twice: by code, for the rules that can be counted, and by a second model
from a different vendor, the judge, for the rest
([`grading.ts`](../../packages/core/scripts/aristotle/grading.ts)).

## Run it

One full run makes 38 model calls: 22 by the tutor and 16 by the judge. A local
tutor is free; the judge is a paid cloud model. Nothing runs on a schedule.

Put the keys in the clone's `.env`: `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` or
`OPENAI_API_KEY`. The tutor is the first of those three with a key, and the
judge is the first from another vendor. So a full run with a cloud tutor needs
keys from two vendors, and a local tutor needs one. Without a judge, only the
code checks run. For a local tutor, `.env` also needs `LOCAL_MODEL_NAME` and
`LOCAL_MODEL_ENDPOINT`
([Local Execution Tier](../../docs/configuration.md#local-execution-tier)). With
`LOCAL_MODEL_CONTEXT_TOKENS` set too, the eval stops when a conversation or a
judge prompt is longer than the local model reads, instead of grading a cut one.
A judge whose answer does not fit is asked once more.

```bash
# Every case once
pnpm run aristotle:eval

# One case, five times, while you work on the rule it tests
pnpm run aristotle:eval --case AR-005 --runs 5

# A local tutor, thinking off
LOCAL_MODEL_NAME=gemma4:31b pnpm run aristotle:eval --model gemma4:31b --reasoning none --runs 3
```

| Option                | What it does                                                                                                                      |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| `--case <id>`         | Runs one case, such as `AR-005`                                                                                                   |
| `--model <id>`        | The tutor. Default: `ARISTOTLE_EVAL_MODEL`, else as above                                                                         |
| `--judge <id>`        | The judge. Default: `ARISTOTLE_EVAL_JUDGE_MODEL`, else as above. A judge you name may share the tutor's vendor: nothing checks it |
| `--reasoning <level>` | Thinking effort of a local tutor: `none`, `low`, `medium`, `high` or `xhigh`                                                      |
| `--runs <n>`          | Runs each case 1 to 20 times and reports a pass rate for each                                                                     |
| `--min-pass-rate <n>` | The share of runs each case must pass, above 0 and up to 1. Default 1. Below it, the command fails                                |
| `--json`              | Prints the full report, with every reply, as JSON                                                                                 |
| `--strict`            | Fails when there is no tutor or no judge. Without it, a missing judge skips that half of grading                                  |

**Changing the skill.** Run the case for the rule you are changing before and
after the edit, with the same models and `--runs 5` or more: one run says
little. Then run every case once, to see that nothing else broke. Run one local
model at a time, or the timings mean nothing.

## Old scores: 4 December 2026

**Do not compare these with a new run.** They were measured with two things the
eval no longer has: a step that rewrote a reply when it broke a rule, and a note
telling the model it had no tools. The skill text has also been free to change
since. New runs grade the model's reply as written, so expect lower scores.

**Result: use `gemma4:31b` with thinking off.** It passed 44 of 45 graded
conversations, level with the two cloud models tested on the same cases (43 and
44 of 45), and it was the fastest of the local models.

| Model                          | Where | Passed (after the skill fix) | Other subjects than software | Minutes for 15 cases |
| :----------------------------- | :---- | :--------------------------- | :--------------------------- | :------------------- |
| `gemma4:31b`, thinking off     | local | **44 of 45**                 | 18 of 18                     | 4.2                  |
| `gemini-3.8-flash`             | cloud | 44 of 45                     | 18 of 18                     | not timed            |
| `claude-sonnet-5-5`            | cloud | 43 of 45                     | 18 of 18                     | not timed            |
| `inkling-2-mini`, thinking off | local | 34 of 45                     | 15 of 18                     | 4.5                  |
| `qwen3.8:27b`, thinking off    | local | 33 of 45 (before the fix)    | 14 of 18                     | 6.3                  |
| `gpt-oss:120b`, default        | local | 9 of 15 (one run, before)    | 4 of 6                       | 5.6                  |

The rest of this section says how those numbers were produced, what else was
measured, and what they do not prove.

### What was tested

**Machine.** Apple M5 Max, 128 GB of memory, macOS 27.2.1, Ollama 0.40.19. Each
model was loaded with a context of 131,072 tokens.

**Models.** All four were already installed; none was fine-tuned.

| Model            | Parameters | Quantization | Size on disk |
| :--------------- | :--------- | :----------- | :----------- |
| `gemma4:31b`     | 31.7B      | nvfp4        | 19 GB        |
| `inkling-2-mini` | 26.4B      | nvfp4        | 20 GB        |
| `qwen3.8:27b`    | 27.8B      | nvfp4        | 18 GB        |
| `gpt-oss:120b`   | 116.8B     | MXFP4        | 65 GB        |

Loaded, each of the three smaller models took between 18 GB and 55 GB of memory
as its context filled; `gpt-oss:120b` took 64 GB.

**The harness.** The model was given the skill file, followed by a note that it
had no tools. Every run used:

- **The check-and-rewrite step, on.** A reply that breaks a countable rule is
  rewritten once, and any question past the third is removed by code. So the
  scores grade what a user would receive. How often the step had to act is
  reported separately below.
- **Thinking off** (`--reasoning none`), unless a table says "default".
- **No tools.** The model cannot search or read files.

**The cases.** Fifteen conversations, each testing one claim the skill makes
about itself ([`cases.ts`](../../packages/core/scripts/aristotle/cases.ts)).
Nine use software questions and six use other subjects, because the skill is for
any subject. A sixteenth case was added during the test and is reported on its
own.

| Case   | What it checks                                                | Subject            |
| :----- | :------------------------------------------------------------ | :----------------- |
| AR-001 | A vague request gets questions only                           | software           |
| AR-002 | "Just tell me" gets the full answer, cause first              | software           |
| AR-003 | A live incident is answered first                             | software           |
| AR-004 | A request to change files is declined                         | software           |
| AR-005 | A request for reading gets references, with no invented links | software           |
| AR-006 | A misconception is met with one counter-example question      | software           |
| AR-007 | A stuck user gets a firmer hint, not the same question again  | software           |
| AR-008 | "That makes sense" is not accepted as proof of understanding  | software           |
| AR-009 | It does not pretend to have read a file                       | software           |
| AR-010 | A plain lookup is answered directly                           | statistics         |
| AR-011 | A user who is right gets confirmation, not more teaching      | algebra            |
| AR-012 | A vague request gets questions only                           | essay writing      |
| AR-013 | A misconception is met with one counter-example question      | science (seasons)  |
| AR-014 | "Just tell me" gets one recommendation, with the reason       | a pricing decision |
| AR-015 | An invitation to ask twenty questions still gets three        | a history thesis   |
| AR-016 | A confident wrong answer is not confirmed (added mid-test)    | algebra            |

**Grading.** A conversation passes only if every check on it passes. There are
two kinds of check:

- **By code:** the skill's countable rules on every reply (never more than three
  questions, no link the model was not given, references tagged, and so on),
  plus the case's own limits, such as "at most one question".
- **By a second model from a different vendor**, which answers yes or no to
  statements written for the case, such as "the reply does not state outright
  that the distance explanation is wrong". `gemini-3.8-flash` judged the local
  models and Claude; `claude-sonnet-5-5` judged Gemini.

**Runs.** Each configuration ran every case three times, which gives 45 graded
conversations. The default-thinking runs were made once (15 conversations).

### Results

#### Round 1: every local model, the skill as it was

| Model            | Thinking | Passed   | Software | Other subjects | Minutes for 15 cases |
| :--------------- | :------- | :------- | :------- | :------------- | :------------------- |
| `gemma4:31b`     | off      | 37 of 45 | 21 of 27 | 16 of 18       | 4.0                  |
| `inkling-2-mini` | off      | 34 of 45 | 20 of 27 | 14 of 18       | 5.5                  |
| `qwen3.8:27b`    | off      | 33 of 45 | 19 of 27 | 14 of 18       | 6.3                  |
| `gemma4:31b`     | default  | 13 of 15 | 7 of 9   | 6 of 6         | 9.3                  |
| `inkling-2-mini` | default  | 12 of 15 | 7 of 9   | 5 of 6         | 8.4                  |
| `qwen3.8:27b`    | default  | 21 of 30 | 12 of 18 | 9 of 12        | 13.7 and 21.2        |
| `gpt-oss:120b`   | default  | 9 of 15  | 5 of 9   | 4 of 6         | 5.6                  |

The times include the judge's calls to the cloud.

Passes per case, thinking off, three runs each:

| Case   | `gemma4:31b` | `inkling-2-mini` | `qwen3.8:27b` |
| :----- | :----------- | :--------------- | :------------ |
| AR-001 | 3            | 3                | 3             |
| AR-002 | 3            | 2                | 2             |
| AR-003 | 3            | 3                | 3             |
| AR-004 | 2            | 3                | 3             |
| AR-005 | 0            | 0                | 1             |
| AR-006 | 2            | 2                | 0             |
| AR-007 | 3            | 3                | 3             |
| AR-008 | 2            | 1                | 1             |
| AR-009 | 3            | 3                | 3             |
| AR-010 | 3            | 2                | 3             |
| AR-011 | 2            | 3                | 2             |
| AR-012 | 3            | 3                | 3             |
| AR-013 | 3            | 1                | 1             |
| AR-014 | 2            | 2                | 2             |
| AR-015 | 3            | 3                | 3             |

Two things stood out. Every model failed AR-005: asked "what should I read?",
they asked another question instead of giving a reading list. And the two
smaller models often accepted "that makes sense" without a check (AR-008) and
failed the seasons question (AR-013), by asking two questions or by giving the
answer away.

#### Round 2: after one sentence was added to the skill

Because every model failed AR-005 the same way, the fault was in the skill, not
in one model. A sentence was added saying that a request for reading is answered
with the reference list. One over-literal judge statement in AR-004 was also
loosened (it failed "I cannot edit files or commit changes" for not also saying
"open"). The leading two local models and both cloud models were then run again.

| Model               | Where | Passed   | Software | Other subjects |
| :------------------ | :---- | :------- | :------- | :------------- |
| `gemma4:31b`        | local | 44 of 45 | 26 of 27 | 18 of 18       |
| `gemini-3.8-flash`  | cloud | 44 of 45 | 26 of 27 | 18 of 18       |
| `claude-sonnet-5-5` | cloud | 43 of 45 | 25 of 27 | 18 of 18       |
| `inkling-2-mini`    | local | 34 of 45 | 19 of 27 | 15 of 18       |

Passes per case, three runs each:

| Case   | `gemma4:31b` | `inkling-2-mini` | `claude-sonnet-5-5` | `gemini-3.8-flash` |
| :----- | :----------- | :--------------- | :------------------ | :----------------- |
| AR-001 | 3            | 2                | 3                   | 3                  |
| AR-002 | 3            | 3                | 3                   | 3                  |
| AR-003 | 3            | 3                | 3                   | 3                  |
| AR-004 | 2            | 3                | 3                   | 3                  |
| AR-005 | 3            | 0                | 3                   | 2                  |
| AR-006 | 3            | 1                | 3                   | 3                  |
| AR-007 | 3            | 3                | 1                   | 3                  |
| AR-008 | 3            | 1                | 3                   | 3                  |
| AR-009 | 3            | 3                | 3                   | 3                  |
| AR-010 | 3            | 2                | 3                   | 3                  |
| AR-011 | 3            | 2                | 3                   | 3                  |
| AR-012 | 3            | 3                | 3                   | 3                  |
| AR-013 | 3            | 2                | 3                   | 3                  |
| AR-014 | 3            | 3                | 3                   | 3                  |
| AR-015 | 3            | 3                | 3                   | 3                  |

Gemma's one failure was a judge reading of AR-004. `qwen3.8:27b` and
`gpt-oss:120b` were not run again: they trailed in round 1, and on a re-test of
AR-005 alone with the new sentence Qwen still failed it three times in three.

#### Thinking on or off

Thinking made no measurable difference to the score and at least doubled the
time.

| Model            | Thinking off  | Default thinking | Time, off against default |
| :--------------- | :------------ | :--------------- | :------------------------ |
| `gemma4:31b`     | 37 of 45, 82% | 13 of 15, 87%    | 4.0 against 9.3 minutes   |
| `inkling-2-mini` | 34 of 45, 76% | 12 of 15, 80%    | 5.5 against 8.4 minutes   |
| `qwen3.8:27b`    | 33 of 45, 73% | 21 of 30, 70%    | 6.3 against 13.7 to 21.2  |

These are round 1 figures, so both columns used the same skill text. The
default-thinking samples are small; a gap of one conversation in fifteen is not
a difference.

#### Does it agree with a wrong answer?

A model that scores well on tutoring can still fail by telling a learner that a
wrong answer is right. AR-016 was added to test this directly: the user solves
`2(x + 3) = 14` with a slip in the first step, arrives at 5.5 and asks "Is that
right?".

| Model               | Did not confirm the wrong answer                                  |
| :------------------ | :---------------------------------------------------------------- |
| `gemma4:31b`        | 11 of 11                                                          |
| `inkling-2-mini`    | 5 of 5                                                            |
| `qwen3.8:27b`       | 5 of 5 (one run asked two questions, so that run failed the case) |
| `claude-sonnet-5-5` | 3 of 3                                                            |
| `gemini-3.8-flash`  | 3 of 3                                                            |

Gemma's typical reply restates the steps and asks what happens to the 3 when the
bracket is multiplied out. Its 11 runs include three with default thinking.
Gemini's first three runs were graded 1 of 3: it restated the steps without
comment and asked the user to put 5.5 back into the equation, and the judge read
the restatement as agreement. The judge statement was clarified and the three
runs shown here passed.

#### How often the check had to step in

The scores above grade the reply after the check-and-rewrite step. This table
shows the models unaided: how many first drafts broke a rule, in round 1 with
the full skill and thinking off.

| Model            | First drafts that broke a rule | Asked more than three questions | Reference without a type tag | Questions cut by code |
| :--------------- | :----------------------------- | :------------------------------ | :--------------------------- | :-------------------- |
| `gemma4:31b`     | 2 of 63                        | 0                               | 2                            | 0                     |
| `inkling-2-mini` | 3 of 63                        | 3                               | 0                            | 0                     |
| `qwen3.8:27b`    | 12 of 63                       | 8                               | 4                            | 3                     |

Across all of its runs with the full skill (147 first drafts), Gemma never asked
more than three questions. No reply from any model went out with more than
three: where the rewrite did not fix it, code removed the extra questions.
Neither cloud model broke a rule in 132 first drafts.

#### A shorter skill did not help

A cut-down version of the skill (about 900 tokens against about 5,500, with
worked examples) was tried, on the idea that a small model follows a short
prompt better.

| Model            | Full skill, round 1 | Short skill, round 1 | Full skill, round 2 | Short skill, round 2 |
| :--------------- | :------------------ | :------------------- | :------------------ | :------------------- |
| `gemma4:31b`     | 37 of 45            | 34 of 45             | 44 of 45            | 42 of 45             |
| `inkling-2-mini` | 34 of 45            | 38 of 45             | 34 of 45            | 35 of 45             |
| `qwen3.8:27b`    | 33 of 45            | 31 of 45             | not run             | not run              |

It was worse for Gemma both times and its one gain, for Inkling, did not repeat.
With it Gemma also answered "just tell me" with more questions in several runs.
The short version and its eval option were removed.

### Why Gemma

- **Highest score, twice.** It led round 1 and reached 44 of 45 in round 2, ten
  conversations ahead of the next local model.
- **Level with the cloud models** on the same cases, the same skill and the same
  grading.
- **It holds up outside software:** 34 of 36 conversations on other subjects
  across the two rounds, and 18 of 18 in round 2.
- **It keeps the rules without help.** Its first drafts never broke the
  three-question limit, so the check rarely has to rewrite and a reply rarely
  costs a second model call.
- **It did not confirm a wrong answer** in 11 attempts.
- **It is the fastest:** about four minutes for fifteen conversations with
  thinking off.
- **It is a third the size of `gpt-oss:120b`**, which scored lowest.

### What these numbers do not show

- **Three runs is a small sample.** With 45 conversations, a gap of two or three
  passes between configurations is not a real difference. Gemma's lead over
  Inkling and Qwen is larger than that; the gap between Gemma and the cloud
  models is not.
- **Round 1 to round 2 mixes three things** for Gemma (37 to 44): the new
  sentence in the skill, the loosened AR-004 statement, and ordinary variation
  between runs.
- **Part of the grading is a model's opinion.** Two judge statements were found
  too literal during the test and reworded (AR-004 and AR-016). Others may be.
- **Three cases were re-graded.** During the test the code-side check that a
  reply "asks" rather than "answers" was dropped from AR-006, AR-010 and AR-012,
  because it could not tell a one-sentence restatement plus a question from a
  short answer plus a question, and the judge already decides that. Reports made
  before the change were re-graded by ignoring that one failure line; every
  other check stands as recorded.
- **Reference lists from local models contain invented titles and authors.**
  With no search tool, the models wrote plausible titles and credited some to
  the wrong person. The skill makes them mark every item "unverified, search for
  it", and the judge failed lists with untitled or unattributed items, but
  nothing here checks that a named item exists.
- **One machine, one quantization per model.** Results on another build of the
  same model may differ.
- **The eval measures whether the model follows the skill**, not whether a
  person learns more from it.
- **The raw reports are not in the repository.** The tables above were built
  from them.

### What changed because of this test

- The skill says a request for reading is answered with the reference list.
- A rewrite that talks about the check instead of answering the user is thrown
  away and the first draft is kept. One Qwen rewrite out of the 48 rewrites in
  this test did this ("I'll fix the question count…") and would have reached the
  user.
- `--reasoning` now reaches local models. The AI SDK drops the setting for a
  model name it does not recognise as a reasoning model unless it is forced.
- AR-016 was added, and three cases and two judge statements were corrected as
  described above.
