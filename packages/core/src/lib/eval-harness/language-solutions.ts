/**
 * The files of a recipe for code that is not TypeScript or JavaScript: the code
 * of its language (`kits/`), or the steps in words, as a comment in that
 * language. A comment changes nothing, so an untouched paste closes no gap.
 */
import path from 'node:path';

import type { Touchpoint } from './inventory-schema';
import {
  codeAtCall,
  type Files,
  FOR_A_PERSON,
  isPlain,
  jsonFile,
  type Kit,
  kitPlace,
  newFile,
  NO_CODE,
  projectOf,
  toFinish,
  workflow,
} from './kits/kit';
import { csharp } from './kits/csharp';
import { go } from './kits/go';
import { java, kotlin } from './kits/jvm';
import { php } from './kits/php';
import { python } from './kits/python';
import { ruby } from './kits/ruby';
import { rust } from './kits/rust';
import { commentMark } from './lex';
import type { Solution } from './solutions';

/** By file ending: Java and Kotlin share their tools, but not their code. */
const KITS: Readonly<Record<string, Kit>> = {
  '.cs': csharp,
  '.go': go,
  '.java': java,
  '.kt': kotlin,
  '.php': php,
  '.py': python,
  '.rb': ruby,
  '.rs': rust,
};

const kitOf = (file: string): Kit | undefined =>
  KITS[path.posix.extname(file).toLowerCase()];

const isProjectFile = (file: string, { project, reads }: Kit) =>
  project.test(path.posix.basename(file)) || reads?.test(file) === true;

/** Whether the recipes for the calls in `files` read a file of the repository: one
 * of these in a language with code of its own, or a project file of that
 * language. */
export function readsFor(files: readonly string[]) {
  const calls = new Set(files.filter(kitOf));
  const kits = new Set([...calls].flatMap((file) => kitOf(file) ?? []));
  return (file: string) =>
    calls.has(file) || [...kits].some((kit) => isProjectFile(file, kit));
}

/** Whether the recipes for a call in another file read this one too. */
export const isForAll = (file: string) =>
  Object.values(KITS).some((kit) => isProjectFile(file, kit));

const UNKNOWN_FOLDER = `The steps have to run in the folder of the project, beside its go.mod, pom.xml and the
like. Is that not the first folder? Add to each "run": working-directory: "<its folder>".`;

/** What names files of the project in its code and in its command. */
const NAMES_FILES: readonly string[] = ['CL-GATE', 'CL-EVAL'];

/** What reads the fields of an answer. */
const NEEDS_SHAPE: ReadonlySet<string> = new Set(['CL-TYPE', 'LR7-retry']);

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
  'LR7-schema-tools': `Does this call give the model tools and also ask for the shape of the answer? Then make
two calls: the first with the tools and no shape, the second without tools, to put the first
answer in the shape you need. If it does only one of the two, there is nothing to do: the
report does not see that, so it goes on saying the same about this check.`,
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
  sources,
}: {
  place: Pick<Touchpoint, 'class' | 'file' | 'line'>;
  requirement: string;
  sources: Parameters<typeof kitPlace>[0]['sources'];
}): Solution['files'] {
  const kit = kitOf(file);
  const { folder, marker } = kit
    ? projectOf({ file, sources, kit })
    : { folder: '', marker: '' };
  const inProject = (own: string) => path.posix.join(folder, own);
  const place = kitPlace({ file, folder, marker, line, sources });
  const comment = (text: string) =>
    text.replace(/^/gm, `${commentMark(file)} `);
  const atPlace = (code: string) => [{ path: `${file}:${line}`, code }];
  const steps =
    requirement === 'CL-EVAL'
      ? evalSteps(place.cases)
      : (STEPS[`${cls} ${requirement}`] ?? STEPS[requirement]);
  const isTest = requirement === 'CL-GATE';
  /** A sentence says why there can be no code, and what to do follows it. */
  const filesOf = (part: Files | string = '') =>
    typeof part === 'string'
      ? atPlace(comment(part ? `${part}\n${steps}` : steps))
      : part.map((f) => newFile(inProject(f.path), toFinish({ ...f, isTest })));
  // `$`, `#`, `?>` or a space mean something in one of these languages, or in the
  // shell that gets the command.
  const names = [file, place.file, ...(kit?.names?.(place) ?? [])];
  if (NAMES_FILES.includes(requirement) && !names.every(isPlain))
    return atPlace(NO_CODE);
  if (kit && isTest)
    return [
      ...filesOf(kit.test(place)),
      workflow({
        ...kit.ci(place),
        folder,
        notes: sources.length > 0 ? [] : [UNKNOWN_FOLDER],
      }),
    ];
  if (requirement === 'CL-EVAL')
    return [
      jsonFile(inProject(place.cases), CASES),
      ...filesOf(kit?.eval(place)),
    ];
  const code =
    (kit && codeAtCall({ kit, cls, requirement, comment })) || comment(steps);
  const mayBeText = cls === 'text-generation' && NEEDS_SHAPE.has(requirement);
  return atPlace(mayBeText ? `${comment(FOR_A_PERSON)}\n${code}` : code);
}
