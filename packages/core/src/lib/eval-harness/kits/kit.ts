/**
 * What the recipes of every language share, and what one language adds to them
 * (`Kit`). An untouched paste must never count as a check, so in every kit the
 * line that names the project's code is a comment, and the program stops with
 * `NOT_WRITTEN` until someone fills it in. Pure.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';

import type { Touchpoint } from '../inventory-schema';
import { languageOf, type Unit, unitsOf } from '../language-links';
import { commentMark } from '../lex';
import { fullNameOf, type HoldingType, typeAt } from './type-at';

/** Files to add, from the folder of the project. */
export type Files = { path: string; code: string }[];

/** A place as its kit sees it. */
export interface KitPlace {
  /** From the folder of the project: `app/ask.py`. */
  file: string;
  /** For a name inside its test, which can stand in others too: `ask`. */
  name: string;
  /** What its test and its eval are called: `app--ask-ee470481`. */
  evalName: string;
  /** The cases of its eval: `evals/app--ask-ee470481.json`. */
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
  /** The type that holds the call. */
  type: HoldingType | null;
}

/** What a pull request runs. */
export interface Job {
  /** The action that installs the language, with its options below it. */
  setup?: string;
  /** Commands, the last one being the check. */
  steps: readonly string[];
}

/** The code of one language. In the code for the call itself, the input is called
 * `prompt` and the answer `text`; the lines around it are written here. */
export interface Kit {
  /** The file that marks the folder of a project, by its base name. */
  project: RegExp;
  /** The other files that it reads, by their path. */
  reads?: RegExp;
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
  /** Stops when a text is over a number of tokens of 4 characters. */
  limit: {
    /** A function that gets only the text, so it fits beside any call. */
    code: string;
    /** In a language where every function is in a class. */
    inClass?: true;
    /** What to do with the text `prompt` of the call. It goes in as a comment. */
    use: string;
  };
  /** Two tries. In place of the call it stops with `NOT_WRITTEN`, and only the
   * error of a wrong shape leads to the second one. */
  retry: string;
  /** Names of other files that stand in its code and in its commands. */
  names?: (place: KitPlace) => string[];
  /** A starting test, or why there can be no code: the steps follow it. */
  test: (place: KitPlace) => Files | string;
  /** Runs the tests on a pull request. */
  ci: (place: KitPlace) => Job;
  /** The program or the test that runs the cases, or why there can be none; ''
   * when the steps say it all. It stops with `TOO_FEW`, names each case that
   * failed, and exits with 1 then. */
  eval: (place: KitPlace) => Files | string;
}

/** A command and a workflow read a path of letters, in any language, digits and
 * these signs as itself. Any other one could start a program there, or be two
 * paths. */
export const isPlain = (file: string) =>
  /^(?!-)[\p{L}\p{M}\p{N}_./@-]*$/u.test(file);

export const NO_CODE = `There is no code here: the path of this file, or the name of its solution, project or
test folder, has a sign in it that code or a command could read as something else, such as a
quote, a space or a line break. Rename it and ask again, or build it by hand.`;

/** Fewer than 3 cases, or one without a word in `must`, prove nothing. */
export const TOO_FEW =
  'Write at least 3 cases, each with words in must: the main rule, a missing fact and a real failure.';

/** For a call that asks for no shape: nobody may read a part of its answer. */
export const FOR_A_PERSON = `Is the answer a text that only a person reads? Then there is nothing to check: leave this
out. The report does not see that, so it goes on saying the same about this check.`;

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
    return [
      comment(
        `Put this ${limit.inClass ? 'in the class, beside the method' : 'above the function or the class'} that makes your call, if it is not there yet.`
      ),
      limit.code,
      comment(`Keep your call as it is. Only its text, here called "prompt", goes through this function:
${limit.use}
3000 is for a model that reads 4096 tokens. Take the context size yours runs with
(Ollama: CONTEXT in "ollama ps") and leave room for the system text, the tools and the
answer. About 4 characters are one token in English; many other languages need more.
Does your call send a list of messages? Give it all their text, in a line before the call.`),
    ].join('\n');
  if (requirement === 'LR7-retry')
    return `${comment(`Move your own call in here as it is, with its check, to the line that stops. They run
once more only when the answer does not fit; any other error goes up at once.`)}\n${retry}`;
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
 * `2fa` → `_2fa`, and none can have a number that is no digit, such as `²`. */
export const pascal = (name: string) =>
  name
    .split(/[^\p{L}\p{M}\p{Nd}]+/u)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
    .replace(/^(?=\d)/, '_');

/** What stands before `.ask(` in Java and C#: the type that holds the call. When
 * none is known, one with the name of the file. */
export function ownerOf({ name, type, unit }: KitPlace) {
  if (type) return fullNameOf(type);
  const names = unit?.names ?? [];
  const made = pascal(name);
  return (
    names.find((n) => n === name) ??
    names.find((n) => n.toLowerCase() === made.toLowerCase()) ??
    made
  );
}

/** `my-ask` → `my_ask`, for a language whose names have no `-`. */
export const snake = (name: string) => name.replace(/\W+/g, '_');

/** Names that say nothing about what is in the file. */
const SAYS_NOTHING =
  /(?:^|\/)(?:__init__\.py|__main__\.py|(?:mod|lib|main)\.rs|index\.php)$/;

/** A name for what is in the file: its own, or that of its
 * folder when the file is an `__init__.py` or a `mod.rs`. */
function nameOf(file: string) {
  const { dir, name } = path.posix.parse(file);
  if (!SAYS_NOTHING.test(file)) return name;
  const folders = dir.split('/').filter((folder) => folder !== 'src');
  return folders.at(-1)?.replaceAll('@', '') || name;
}

/** What an eval is called: the whole path without its ending, with `--` between
 * the parts (`src--chat--index`). Letters of any alphabet stay; signs go, and so
 * does a dot or a dash at the start, which hides a file or reads as an option.
 * A short hash of the path follows when the name no longer gives that path back,
 * when a judge may have it, and when the file is no TypeScript or JavaScript:
 * `client.py` can stand beside `client.ts`. So no two places share a name, also
 * when only a part of the path is `shown`. */
export function evalName(file: string, shown = file) {
  const { dir, name, ext } = path.posix.parse(shown);
  const whole = path.posix.join(dir, name);
  const text = whole
    .replaceAll('/', '--')
    .replace(/[^\p{L}\p{M}\p{N}_.-]/gu, '')
    .replace(/^[.-]+/, '');
  const isExact =
    /^\.[cm]?[jt]sx?$/.test(ext) && text.replaceAll('--', '/') === whole;
  if (isExact && !text.startsWith('judge-')) return text;
  const hash = createHash('sha256').update(file).digest('hex').slice(0, 8);
  return `${text || 'call'}-${hash}`;
}

/** What a test and an eval are called that stand in the package of their file:
 * no other file gives this name, and no person does, as with `AskTest`. */
export const nameInPackage = ({ folder, file }: KitPlace) =>
  pascal(evalName(path.posix.join(folder, file), path.posix.basename(file)));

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
  line,
  sources,
}: {
  file: string;
  folder: string;
  marker?: string;
  /** Of the call. */
  line?: number;
  sources: Parameters<typeof unitsOf>[0];
}): KitPlace => {
  const own = path.posix.relative(folder, file);
  // Two projects can have the same path in them.
  const called = evalName(file, own);
  // The code of the other calls says nothing about this one, and takes long to read.
  const readable = sources.filter(
    (s) => s.file === file || !languageOf(s.file)
  );
  const unit = unitsOf(readable).find((u) => u.file === file) ?? null;
  return {
    file: own,
    name: nameOf(file),
    evalName: called,
    cases: `evals/${called}.json`,
    folder,
    marker,
    sources: sources.map((s) => ({
      ...s,
      file: path.posix.relative(folder, s.file),
    })),
    unit,
    type: unit && line ? typeAt({ ...unit, line }) : null,
  };
};

/** The code of a file with a comment at its top. In PHP it follows the opening
 * tag: what stands before that is printed. */
function withTop({
  path,
  code,
  top,
}: {
  path: string;
  code: string;
  top: string;
}) {
  const mark = path.endsWith('.yml') ? '#' : commentMark(path);
  return code.replace(
    /^(?:<\?php\n\n)?/,
    (tag) => `${tag}${top.replace(/^/gm, `${mark} `)}\n`
  );
}

/** A file that the project may have already: its first line says so. */
export const newFile = (path: string, code: string) => ({
  path,
  code: withTop({
    path,
    code,
    top: 'If this file exists, keep it and add only what is missing.',
  }),
});

const FAKE_MODEL = `A test asks no real model. Give the function a stand-in for its client or its command, or
let the client call a small server that the test starts: it always sends the same answer.`;
const REAL_MODEL = `An eval asks the real model through your own function. Does that function also save or send
something? Then the eval does it too: call only the part that asks the model.`;
const MOVE_OUT = `Is the call in main, outside of any function, or in a function that gives nothing back?
Then first move it, with the lines that read its answer, to a function that returns the
answer, and call that one from the old place.`;
const OWN_NAME = 'Where it says "ask", put the name of your own function.';

/** The code of a test or an eval that a person has to finish, with what they
 * have to know for it. The same in every language. */
export const toFinish = ({
  isTest,
  ...file
}: {
  path: string;
  code: string;
  isTest: boolean;
}) =>
  withTop({
    ...file,
    top: [
      isTest ? FAKE_MODEL : REAL_MODEL,
      MOVE_OUT,
      ...(/\bask(?:Async)?\b/i.test(file.code) ? [OWN_NAME] : []),
    ].join('\n'),
  });

/** A list that a person fills in. */
export const jsonFile = (path: string, code: string) => ({
  path,
  code: `// If this file exists, keep it and add to it. Take this line out: JSON has no comments.\n${code}`,
});

/** A workflow that runs `steps` in `folder`, the last one being the check. A step
 * goes in as it is, so a path in it has to be plain. Its name is not `ci.yml`,
 * which a project may have for something else. */
export function workflow({
  setup,
  steps,
  folder = '',
  notes = [],
}: Job & { folder?: string; notes?: readonly string[] }) {
  const all = [
    'Another workflow runs on pull requests already? Add the steps after the checkout to it.',
    ...notes,
  ];
  // Without quotes YAML reads a folder such as `null` or `@acme` as something else.
  const at = folder
    ? `\n        working-directory: ${JSON.stringify(folder)}`
    : '';
  const lines = [
    ...(setup ? [`uses: ${setup.replaceAll('\n', '\n        ')}`] : []),
    ...steps.map((step) => `run: ${step}${at}`),
  ];
  return newFile(
    '.github/workflows/ai-checks.yml',
    `# ${all.join('\n').replaceAll('\n', '\n# ')}
on: pull_request
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
${lines.map((line) => `      - ${line}`).join('\n')}`
  );
}
