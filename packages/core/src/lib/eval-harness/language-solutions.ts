/**
 * The files of a recipe for code that is not TypeScript or JavaScript: the
 * steps in words, as a comment in the language of the file. A comment changes
 * nothing, so an untouched paste closes no gap.
 */
import type { Touchpoint } from './inventory-schema';
import { evalName } from './kits/kit';
import { commentMark } from './lex';
import type { Solution } from './solutions';

/** By `<class> <requirement>`, or by `<requirement>` for any call. */
const STEPS: Readonly<Record<string, string>> = {
  'CL-TYPE': `After the call: read the answer as JSON, check every field you use, and
stop with an error when one is missing or wrong.`,
  'embedding CL-TYPE': `After the call: check that the vector has the size your model gives, and
stop with an error when it has another one.`,
  'agent-cli CL-TYPE': `After the command: stop when its exit code is not 0. Then read what it
printed as JSON, check every field you use, and stop with an error when one
is missing or wrong.`,
  'CL-GATE': `Add a test of this file to the tests of this project. Give the code a model
that always gives the same answer, and check the result. Run the tests on
every pull request.`,
  'LR7-context-budget': `Before the call: count the characters of everything it sends and divide by 4;
that is about the number of tokens in English. Stop with an error when it is
over the context size your model runs with, less some room for the answer
(Ollama: CONTEXT in "ollama ps"). Never shorten the input without saying so.`,
  'LR7-retry': `When the answer does not fit, make the same call once more. When that answer
does not fit either, stop with the error.`,
  'LR7-schema-tools': `Make two calls: the first with the tools and no shape, the second without
tools, to put the first answer in the shape you need.`,
};

const evalSteps = (
  cases: string
) => `Write your own cases in ${cases}. Then write a small program in
this language that
1. stops when there are fewer than 3 cases, or one has no words in "must";
2. gives each "input" to the function that makes this call;
3. checks that the answer holds every word in "must" and none in "mustNot";
4. prints PASS or FAIL for each case, and exits with 1 when one failed.`;

/** The same in every language. No real answer holds these words, so the eval
 * fails until someone writes the cases. */
const CASES = `[
  {
    "id": "main-rule",
    "input": "A short, realistic question that the main rule decides.",
    "must": ["a word the right answer has to hold"],
    "mustNot": ["a word only a wrong answer holds"]
  },
  {
    "id": "missing-fact",
    "input": "The same question with a fact left out.",
    "must": ["a word that says what is missing"],
    "mustNot": ["a word of an answer that makes the fact up"]
  },
  {
    "id": "real-failure",
    "input": "A question that got a wrong answer before.",
    "must": ["a word the right answer has to hold"],
    "mustNot": ["a word of that wrong answer"]
  }
]
`;

export function languageFiles({
  place: { class: cls, file, line },
  requirement,
}: {
  place: Pick<Touchpoint, 'class' | 'file' | 'line'>;
  requirement: string;
}): Solution['files'] {
  const cases = `evals/${evalName(file)}.json`;
  const isEval = requirement === 'CL-EVAL';
  const steps = isEval
    ? evalSteps(cases)
    : (STEPS[`${cls} ${requirement}`] ?? STEPS[requirement]);
  const code = steps.replace(/^/gm, `${commentMark(file)} `);
  return [
    ...(isEval ? [{ path: cases, code: CASES }] : []),
    { path: `${file}:${line}`, code },
  ];
}
