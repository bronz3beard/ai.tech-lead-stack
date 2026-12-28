/**
 * What the recipes of every language share, and what one language adds to them
 * (`Kit`). An untouched paste must never count as a check, so in every kit the
 * line that names the project's code is a comment, and the program stops with
 * `NOT_WRITTEN` until someone fills it in. Pure.
 */
import path from 'node:path';

import { type Unit, unitsOf } from '../language-links';

/** Files to add, from the folder of the project. */
export type Files = { path: string; code: string }[];

/** A place as its kit sees it. */
export interface KitPlace {
  /** From the folder of the project: `app/ask.py`. */
  file: string;
  /** What its test and its eval are called: `ask`. */
  name: string;
  /** The cases of its eval: `evals/ask.json`. */
  cases: string;
  /** The folder of the project, '' for the repository. */
  folder: string;
  /** Its package and what it declares; null when that is not known. */
  unit: Unit | null;
}

/** The code of one language. */
export interface Kit {
  /** The file that marks the folder of a project, by its base name. */
  project: RegExp;
  /** A starting test, or a sentence when there can be no code. */
  test: (place: KitPlace) => Files | string;
  /** The steps of a workflow, the last one runs the tests. */
  ci: (place: KitPlace) => string[];
  /** The program that runs the cases, or a sentence. It stops with `TOO_FEW`,
   * prints PASS or FAIL for each case, and exits with 1 when one failed. */
  eval: (place: KitPlace) => Files | string;
}

export const NOT_WRITTEN = 'Not written yet';
/** Fewer than 3 cases, or one without a word in `must`, prove nothing. */
export const TOO_FEW =
  'Write at least 3 cases, each with words in must: the main rule, a missing fact and a real failure.';
/** How to start a program, for a comment in it. */
export const runWith = ({ folder }: KitPlace, command: string) =>
  `Run it${folder && ` in ${folder}`} with: ${command}`;

/** `my-ask` → `my_ask`, for a language whose names have no `-`. */
export const snake = (name: string) => name.replace(/\W+/g, '_');

/** What an eval is called: `SKILL.md`, `index.ts` and `route.ts` say nothing, so
 * those take the name of their folder. */
export function evalName(file: string) {
  const { dir, name } = path.posix.parse(file);
  const isPlain = /^(?:SKILL|index|route|__init__|__main__)$/.test(name);
  const own = isPlain ? path.posix.basename(dir) : name;
  return own.replace(/[^\w.-]/g, '') || name;
}

/** The folder of the project that holds `file`, '' for the repository. */
export function projectFolder({
  file,
  sources,
  project,
}: {
  file: string;
  sources: readonly { file: string }[];
  project: RegExp;
}) {
  const folders = sources
    .filter((s) => project.test(path.posix.basename(s.file)))
    .map((s) => path.posix.dirname(s.file))
    .filter((dir) => file.startsWith(`${dir}/`));
  return folders.sort((a, b) => b.length - a.length)[0] ?? '';
}

export const kitPlace = ({
  file,
  folder,
  sources,
}: {
  file: string;
  folder: string;
  sources: Parameters<typeof unitsOf>[0];
}): KitPlace => ({
  file: path.posix.relative(folder, file),
  name: evalName(file),
  cases: `evals/${evalName(file)}.json`,
  folder,
  unit: unitsOf(sources).find((u) => u.file === file) ?? null,
});

/** A workflow that runs `steps` in `folder`, the last one being the check. */
export function workflow({
  steps,
  folder = '',
}: {
  steps: readonly string[];
  folder?: string;
}) {
  const lines = steps.map((step) => {
    const isRun = step.startsWith('run:') && folder !== '';
    const all = isRun ? `${step}\nworking-directory: ${folder}` : step;
    return `      - ${all.replaceAll('\n', '\n        ')}`;
  });
  return {
    path: '.github/workflows/ci.yml',
    code: `# Already have a workflow for pull requests? Add only the last step to it.
on: pull_request
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
${lines.join('\n')}`,
  };
}
