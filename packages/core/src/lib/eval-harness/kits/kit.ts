/**
 * What the recipes of every language share, and what one language adds to them
 * (`Kit`). An untouched paste must never count as a check, so in every kit the
 * line that names the project's code is a comment, and the program stops with
 * `NOT_WRITTEN` until someone fills it in. Pure.
 */
import path from 'node:path';

import type { Touchpoint } from '../inventory-schema';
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
  /** The file that marks that folder, by its base name: `pom.xml`. '' when none
   * was found. */
  marker: string;
  /** The files at hand, such as the project files, from that folder. */
  sources: Parameters<typeof unitsOf>[0];
  /** What it declares, and its text without comments; null when that is not at
   * hand. For its package: `packageOf`. */
  unit: Unit | null;
}

/** The code of one language. In the code for the call itself, the input is called
 * `prompt` and the answer `text`; the lines around it are written here. */
export interface Kit {
  /** The file that marks the folder of a project, by its base name. */
  project: RegExp;
  /** For a build of many modules: its commands run in the outermost folder that
   * holds such a file, not in the nearest one. */
  outermost?: true;
  /** Reads `text` as JSON of a fixed shape. */
  shape: {
    /** What the file has to import. */
    needs: string;
    /** The shape, with one example field called `replaceWithYourFields`. */
    fields: string;
    /** Sets `answer`, or stops with an error. It goes in as a comment. */
    check: string;
  };
  /** Stops when `prompt` is over 3000 tokens of 4 characters. */
  limit: string;
  /** Two tries. In place of the call it stops with `NOT_WRITTEN`, and only the
   * error of a wrong shape leads to the second one. */
  retry: string;
  /** Names of other files that stand in its code and in its commands. */
  names?: (place: KitPlace) => string[];
  /** A starting test, or why there can be no code: the steps follow it. */
  test: (place: KitPlace) => Files | string;
  /** The steps of a workflow, the last one runs the tests. */
  ci: (place: KitPlace) => string[];
  /** The program or the test that runs the cases, or why there can be none; ''
   * when the steps say it all. It stops with `TOO_FEW`, names each case that
   * failed, and exits with 1 then. */
  eval: (place: KitPlace) => Files | string;
}

/** A command and a workflow read such a path as itself. Any other one could
 * start a program there, or be two paths. */
export const isPlain = (file: string) => /^(?!-)[\w./@-]*$/.test(file);

export const NO_CODE = `There is no code here: the path of this file, or the name of its solution, project or
test folder, has a sign in it that code or a command could read as something else, such as a
quote, a space or a line break. Rename it and ask again, or build it by hand.`;

export const NOT_WRITTEN = 'Not written yet';
/** Fewer than 3 cases, or one without a word in `must`, prove nothing. */
export const TOO_FEW =
  'Write at least 3 cases, each with words in must: the main rule, a missing fact and a real failure.';

/** The code for a call, with what to do in `comment` lines; null when the kit
 * has none. */
export function codeAtCall({
  kit: { shape, limit, retry },
  cls,
  requirement,
  comment,
}: {
  kit: Kit;
  cls: Touchpoint['class'];
  requirement: string;
  comment: (text: string) => string;
}): string | null {
  if (requirement === 'CL-TYPE' && cls !== 'embedding')
    return [
      comment(
        cls === 'agent-cli'
          ? 'After the command, in the same function. Stop first when its exit code is not 0;\n"text" is what it printed.'
          : 'After the call, in the same function; "text" is the answer it returned.'
      ),
      comment(`Needs: ${shape.needs}\nFirst name every field you use here:`),
      shape.fields,
      comment(
        `Then take the comment off this check, and use only "answer" from here on:\n${shape.check}`
      ),
    ].join('\n');
  if (requirement === 'LR7-context-budget')
    return `${comment(`Before the call, in the same function; "prompt" is all the text your call sends.
3000 is for a model that reads 4096 tokens. Take the context size yours runs with
(Ollama: CONTEXT in "ollama ps") and leave room for the answer. About 4 characters
are one token in English; many other languages need more.`)}\n${limit}`;
  if (requirement === 'LR7-retry')
    return `${comment(`Move your own call and its check in here, to the line that stops. They run once more
only when the answer does not fit; any other error goes up at once.`)}\n${retry}`;
  return null;
}

/** How to start a program, for a comment in it. */
export const runWith = ({ folder }: KitPlace, command: string) =>
  `Run it${folder && ` in ${folder}`} with: ${command}`;

/** The package of a file as an import would name it, with a dot in every
 * language but Go: `shop`, `App.Ai`, `example.com/shop/ask`. '' when the file
 * names none, or when its text or `go.mod` and the like are not at hand. */
export const packageOf = ({ unit }: KitPlace) =>
  unit && !unit.home.startsWith('.') ? unit.home : '';

/** `my-ask` → `MyAsk`, for the name of a class. None can start with a digit, so
 * `2fa` → `_2fa`. */
export const pascal = (name: string) =>
  name
    .split(/[-_.]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
    .replace(/^(?=\d)/, '_');

/** `my-ask` → `my_ask`, for a language whose names have no `-`. */
export const snake = (name: string) => name.replace(/\W+/g, '_');

/** What an eval is called: `SKILL.md`, `index.ts` and `mod.rs` say nothing, so
 * those take the name of their folder. */
export function evalName(file: string) {
  const { dir, name } = path.posix.parse(file);
  const isPlain = /^(?:SKILL|index|route|mod|__init__|__main__)$/.test(name);
  const own = isPlain ? path.posix.basename(dir) : name;
  return own.replace(/[^\w.-]/g, '') || name;
}

/** The project that holds `file`: its folder, '' for the repository, and the
 * file that marks it. */
export function projectOf({
  file,
  sources,
  kit: { project, outermost },
}: {
  file: string;
  sources: readonly { file: string }[];
  kit: Pick<Kit, 'project' | 'outermost'>;
}): Pick<KitPlace, 'folder' | 'marker'> {
  const found = sources
    .map((s) => path.posix.parse(s.file))
    .filter(
      ({ dir, base }) =>
        project.test(base) && (!dir || file.startsWith(`${dir}/`))
    )
    .map(({ dir, base }) => ({ folder: dir, marker: base }))
    .sort((a, b) => b.folder.length - a.folder.length);
  return found.at(outermost ? -1 : 0) ?? { folder: '', marker: '' };
}

export const kitPlace = ({
  file,
  folder,
  marker = '',
  sources,
}: {
  file: string;
  folder: string;
  marker?: string;
  sources: Parameters<typeof unitsOf>[0];
}): KitPlace => ({
  file: path.posix.relative(folder, file),
  name: evalName(file),
  cases: `evals/${evalName(file)}.json`,
  folder,
  marker,
  sources: sources.map(({ file: own, text }) => ({
    file: path.posix.relative(folder, own),
    text,
  })),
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
