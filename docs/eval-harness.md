# eval-harness

`eval-harness` finds every place in a project where AI is used, tells you which
safety checks are missing there, and gives you the code to add them.

Two kinds of check matter:

- An **eval** is a small set of known cases that you send to the model, and a
  program that checks the answers. It shows whether the answers are still good
  after you change a prompt or a model. A normal test cannot show that, because
  a model does not answer the same way twice.
- A **harness check** is ordinary code around the model: it checks the shape of
  the answer, refuses an input that is too long, asks once more after a bad
  answer, runs a test on every pull request, or asks a person first. It works
  the same way every time.

A **place** is one spot that uses AI: a model call, a command that starts an AI
program, a prompt file, or the tools of an MCP server.

## An example

This code sends whatever the customer wrote to a small model on your own
computer:

```ts
import { generateText } from 'ai';
import { ollama } from 'ai-sdk-ollama';

export async function summarize(letter: string) {
  const { text } = await generateText({
    model: ollama('gemma4:12b'),
    prompt: letter,
  });
  return text;
}
```

The report says:

> **Needs a harness check**: limit on the input (`LR7-context-budget`) · free
> text answer in `src/letters` · 1 place · priority ≥ 0.6 · small effort
>
> No token or byte limit on the input was found in the functions around the call
> or in a file that imports it, so a small local model may drop part of it. See
> `summarize.ts:5`.
>
> Fix: Refuse an input the model cannot read whole

"Fix" is a link to the code for this place, in the language of the file. Here it
is a small function, and one change in your own call. A letter that is too long
now stops with a clear message, before any call is made:

```ts
  prompt: fitToContext(letter, 3000),
```

Scan again, and the entry is gone.

## Three answers, never a guess

For each check the scan says one of three things:

| In the report | Meaning                                                       |
| ------------- | ------------------------------------------------------------- |
| ✓             | The check is there. The scan found the proof in the code.     |
| ✗             | The check is missing. Everything that could hold it was read. |
| ?             | It could not tell. The report names the file to open.         |

A `?` is no fault of your code. The scan only reads files; it never runs them,
so some things cannot be seen. Fixed rules decide, not a model.

```mermaid
flowchart LR
  code["Your code"] --> places["Every place<br/>that uses AI"]
  places --> asked{"Which safety checks<br/>are there?"}
  asked -->|"found"| there["There<br/>nothing to do"]
  asked -->|"looked for, not found"| gone["Missing"]
  asked -->|"cannot be seen"| unsure["Could not tell<br/>the report names the file to look at"]
  gone --> evals["Needs an eval<br/>small cases sent to the model"]
  gone --> harness["Needs a harness check<br/>code around the call"]
  evals --> fix["The code or the steps for it,<br/>in the language of that file"]
  harness --> fix
```

## What it reads and writes

A script does the whole scan. It never calls a model, the network or another
program. It reads the project and writes only under
`<root>/.tls/output/eval-harness/<YYYY-MM-DD>/`. Git ignores `.tls/` through its
own `.tls/.gitignore`, which holds `*`; your `.gitignore` is not changed.

It parses TypeScript and JavaScript, reads ten more languages by fixed rules for
each SDK, and looks for the addresses of model providers and for agent commands
in the rest ([Languages](eval-harness-rules.md#languages)). Every report lists
what it is known to miss. Missing checks are ranked by fixed rules, not by the
opinion of a model; which checks count is in one file,
[the list of checks](control-ladder.md).

The skill (`/tls:eval-harness`) runs the script. In full mode it also lets a
model look at the code of at most five of the entries. The script then checks
the form of the model's answer (a verdict, and a line that stands in that code),
not whether the verdict is right.

## Run it

From a linked project: `./.ai/rtk-run run eval-harness run`. In this repository:
`bash scripts/eval-harness.sh run`. The target is the current directory unless
you pass `--root <dir>`. Both an npm install and a clone have the script. In a
project without `./.ai/rtk-run`, use
`npx -y tech-lead-stack@latest tool eval-harness run`. Do the same when
`./.ai/rtk-run` says that the tool is not in the npm package: that file is from
an older version, and `npx -y tech-lead-stack@latest init` updates it.

`eval-harness <command> [--root <dir>] [--model-class small|mid|large] [--ladder <path>] [--now <iso datetime>] [--max-bytes <n>]`

| Command               | Does                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inventory`           | Prints the inventory (stack, places, mode) as JSON.                                                                                                                             |
| `run`                 | Inventory, controls, sources, graph and scores; writes `graph.json` and `report.md`.                                                                                            |
| `summary`             | Prints the first ten grouped entries (`top`), each with its `need` (`eval` or `harness`), and the ranked gaps of the latest `graph.json`, at most `--max-bytes` (default 8000). |
| `show <place>`        | Prints one place with its gaps, notes, controls, checks, linked findings and retro entries, and the code to build for it (`solutions`), capped the same way.                    |
| `pass-prompt <place>` | Full mode: writes the exact model-pass prompt to `passes/<slug>.prompt.txt`.                                                                                                    |
| `pass-wrap <place>`   | Full mode: wraps the model's raw `<slug>.answer.txt` into `<slug>.json`.                                                                                                        |
| `merge`               | Full mode: validates the pass files; when none fails, rewrites `report.md` with them.                                                                                           |

`<place>` is the name of a place as the report shows it under "Every place,
check by check".

Every command prints `mode: script-only` or `mode: full` on stderr (the model
class picks it, below), then checks the list of checks before it runs the
command. `--ladder` defaults to the stack's `.ai/control-ladder.json`; `--now`
fixes the run's clock, so the same input and `--now` give byte-identical
`graph.json` and `report.md`. `inventory` and `run` also print the discovered
stack on stderr,
`stack: <language> <n> files (parsed|SDK rules|provider hosts only), …`, before
they write anything.

| Exit | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Done.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `1`  | `merge`: a model pass failed validation. Fix that file once and run `merge` again.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `2`  | Usage or environment. Any command: a bad command, flag or model class; a list of checks (`--ladder`) that cannot be read or is not valid. `run`: a bad `--now`, or a list without a check that the table of required checks names. `summary`, `show`: a bad `--max-bytes`. `summary`, `show` and the full-mode commands: no `graph.json` yet. `show`: an unknown place; `pass-prompt`, `pass-wrap`: one outside the top five. A missing answer file (`pass-wrap`) or no pass files (`merge`). `pass-prompt`, `pass-wrap` or `merge` in script-only mode. |
| `3`  | No check in the list is switched on. The owner switches them on ([the list of checks](control-ladder.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `4`  | `inventory`, `run`: no code file was read (tests do not count) and no place that uses AI was found, so a report would look clean while covering nothing. Nothing is written.                                                                                                                                                                                                                                                                                                                                                                             |
| `41` | `summary`, `show`: the output cannot fit `--max-bytes` even with every droppable list empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Work through the report

1. Open `report.md`; the script prints where it is. Start with **What to build
   first**: at most ten entries. One entry is one fix, for all the places it
   names.
2. Read the second line of an entry. It says what can go wrong, and links to
   your code.
3. Follow **Fix**. There are the files to add or change, with their code,
   written for your project: its language, its folders, its test tool. A path
   with a line number is code you have. Any other path is a new file.
4. Write the parts that only you can know, such as the fields of an answer or
   the cases of an eval. The code says `Not written yet` there. As long as it
   does, the check counts as missing.
5. Run the command the fix names, then scan again. When the check is found, the
   entry is gone.

Your coding agent can do this with you: run `/tls:eval-harness` and pick an
entry. The skill itself changes no code of yours. It hands the fix to a skill
that builds, and only for the entries you pick.

Below the entries stand two lists. **Evals to add** has every place without an
eval. **Could not tell** has the checks that may be there: open the file it
names, and when the check is there, you are done. An eval that only looks
whether some answer came back stands here too: any answer passes it, so give it
a case whose right answer you know.

Often the reason stands in brackets behind that file, such as "its model is
faked". [What each reason means](eval-harness-rules.md#why-a-file-is-no-proof).

### The code you get

| Your code is in                                                       | You get                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| TypeScript, JavaScript, Python, Go, Java, Kotlin, C#, PHP, Ruby, Rust | code for each missing check, in that language                       |
| any other language                                                    | the same in steps, in words, and the file with the cases of an eval |

A few projects get steps in a listed language too, for example a Go program
without a `go.mod`. The [exact rules](eval-harness-rules.md#what-to-build) name
them.

### What is in the report

| Part                        | What it tells you                                                 |
| --------------------------- | ----------------------------------------------------------------- |
| What to build first         | the most important fixes, at most ten                             |
| Stack                       | your languages, and how well the scan reads each one              |
| Evals to add                | every place without an eval                                       |
| Could not tell              | every check that may be there, with the file to open              |
| How to build each one       | the code or the steps for every fix                               |
| Where AI is used            | your folders, with how many places and checks each has            |
| What the names mean         | each check in one sentence                                        |
| Every place, check by check | one row for each place                                            |
| Judges                      | models that score answers, and how often they agree with a person |
| What I could not see        | what the scan did not read or did not understand                  |

## What leaves your computer

- **The scan sends nothing.** It reads files and writes the report.
- **An eval that you build sends its cases to a model** each time you run it. A
  model in the cloud can cost money.
- **In full mode a model looks at up to five entries.** That is the model of the
  agent you work with, or one you run yourself. It gets the code around each
  place, up to 40 lines on each side. What may be a secret is blanked first.
  That is a help, not a promise, so keep secrets out of your code. To leave this
  step out, scan with `--model-class small`.
- **The report holds names and short pieces of your code.** It stays in
  `.tls/output/`, which git ignores.

## The exact rules

What counts as a place that uses AI, what proves a check, what stays "could not
tell", how the priority is worked out and which file does what:
[the exact rules](eval-harness-rules.md).
