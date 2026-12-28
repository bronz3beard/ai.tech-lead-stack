/**
 * The commands a shell text runs, each with the folder it runs in: read word by
 * word, so a command in a comment, a text (`echo "npm test"`) or an argument
 * (`npm install jest`) is none. What stands before a command (`A=b`, `sudo`,
 * `timeout 60`, `npx`) is taken away, and the commands inside another one are
 * read too (`bash -c "…"`, `concurrently "…"`, `$(…)`). Pure.
 */
import path from 'node:path';

/** A package script that a text runs. */
export interface AliasCall {
  name: string;
  /** What `--filter`, `-F` or `-w` selects; several with a comma between. */
  filter: string | null;
  /** In every package that has it (`-r`, `--workspaces`). */
  isAll?: true;
  /** Where it runs, from the folder of the text (`cd`, `-C`, `--prefix`); null
   * when a variable gives it. */
  folder?: string | null;
}

export interface Command {
  /** The program and its arguments, without quotes. */
  words: string[];
  /** Where it runs, from the folder of the text; null when a variable gives it. */
  folder: string | null;
  /** It always runs, and the text fails with it. */
  isSure: boolean;
  /** Behind a program that is not known to run it (`docker run x ./a.sh`). */
  isGuess?: true;
  /** The package script it runs. */
  call?: AliasCall;
  /** What the script gets as arguments. */
  args?: string[];
  /** What `pnpm x` and `yarn x` run where no script has the name `x`. */
  program?: Command[];
  /** The `.sh` file it runs. */
  file?: string;
}

const list = (text: string) => new Set(text.split(' '));

/** Commands that run no other program. */
export const RUNS_NO_OTHER = list(
  'cd pushd popd gh echo printf export set unset local declare readonly mkdir cp mv rm ln ls cat ' +
    'touch chmod chown true false : exit return git curl wget tar zip unzip sleep wait apt apt-get ' +
    'brew test [ [[ grep rg sed awk head tail wc sort uniq cut tr tee diff jq date pwd ' +
    'dirname basename which type read shift alias umask ulimit kill for case select function ' +
    'shellcheck shfmt tsc eslint prettier biome stylelint markdownlint'
);

/** Programs that run the command after them, with their flags that take the
 * next word. A number after them is theirs too (`timeout 60`). */
const BEFORE = new Map(
  (
    'sudo=-u,-g env=-u,-C exec=-a command nohup nice timeout=-s,-k stdbuf time setsid xvfb-run=-s ' +
    'xargs=-I,-d,-a corepack cross-env cross-env-shell dotenv=-e,-c,-p npx=-p,--package pnpx bunx c8=-r,--reporter,-o nyc=-r,--reporter'
  )
    .split(' ')
    .map((entry): [string, string[]] => {
      const [program, flags = ''] = entry.split('=');
      return [program, flags.split(',')];
    })
);
const SHELLS = list('bash sh zsh dash ksh source .');
/** Before a command inside a condition, a loop or a function. */
const OPENS = list('if while until for case select {');
const CLOSES = list('fi done esac }');
const BETWEEN = list('then do else elif !');

const MANAGERS = list('npm pnpm yarn');
/** Flags that take the next word as their value: a package, or its folder. */
const PACKAGE_FLAGS = list('--filter -F --workspace workspace');
const FOLDER_FLAGS = list('-C --dir --prefix --cwd');
const ALL_FLAGS = list('-r --recursive -ws --workspaces workspaces');
/** Words before the name of a script that say nothing about its place. */
const RUNS = list('run run-script foreach');
/** Package-manager commands that run the program after them. */
const EXECS = list('exec dlx x');
/** Package-manager commands that are not scripts. */
const BUILTINS = list('exec dlx install i ci add x');
/** `npm t` and `pnpm t` are `npm test`, but `npm run t` and `yarn t` run the
 * script `t`. */
const SHORT_TEST = list('t tst');
const NAME = /^\w[\w:.-]*$/;
/** After `npm run` every word is one, but not a variable or the pattern of pnpm. */
const NAME_AFTER_RUN = /^[^/$*`{(][^$*`{(]*$/;
/** No path of a real repository is longer. */
const MAX_PATH = 1_000;
/** So many words of one command are read. */
const MAX_WORDS = 50;

/** `/usr/bin/bash`, `node_modules/.bin/jest`, `tsx@4`: the program itself. */
export const programOf = (word = '') =>
  word.slice(word.lastIndexOf('/') + 1).replace(/(.)@.*$/, '$1') || word;

/** The folder after `cd to`; null when it is not known. */
const goTo = (from: string | null, to: string | undefined) =>
  from === null || !to || /^[/~-]|\$/.test(to) || from.length > MAX_PATH
    ? null
    : path.posix.normalize(path.posix.join(from, to));

/** The script a package-manager command runs, and the words from its name on;
 * no script for `npm install` and the like. */
function scriptCall(words: readonly string[], here: string | null) {
  const manager = programOf(words[0]);
  let name: string | null = null;
  let filter: string | null = null;
  let isAll = false;
  let isRun = false;
  let folder = here;
  let at = words.length;
  let end = words.length;
  for (let j = 1; j < Math.min(words.length, MAX_WORDS); j += 1) {
    const [flag, value] = /^-.*?=/.test(words[j])
      ? words[j].split(/=(.*)/)
      : [words[j]];
    // What follows the name goes to the script, but npm reads its own flags.
    if (flag === '--' || (name && manager !== 'npm')) {
      end = j;
      break;
    }
    const isPackage =
      PACKAGE_FLAGS.has(flag) || (flag === '-w' && manager === 'npm');
    if (isPackage || FOLDER_FLAGS.has(flag)) {
      const given = value ?? words[(j += 1)];
      // `--filter a --filter b`
      if (isPackage) filter = filter ? `${filter},${given}` : (given ?? null);
      else folder = goTo(here, given);
    } else if (ALL_FLAGS.has(flag)) isAll = true;
    else if (!name && RUNS.has(flag)) isRun = true;
    else if (!name && !flag.startsWith('-')) {
      at = j;
      if (
        isRun && MANAGERS.has(manager)
          ? !NAME_AFTER_RUN.test(flag)
          : !NAME.test(flag) || (!isRun && BUILTINS.has(flag))
      )
        break;
      const isTest = /^p?npm$/.test(manager) && !isRun && SHORT_TEST.has(flag);
      name = isTest ? 'test' : flag;
    }
  }
  return {
    rest: words.slice(at),
    args: words.slice(words[end] === '--' ? end + 1 : end),
    folder: filter !== null || isAll ? null : folder,
    call: name
      ? {
          name,
          filter,
          ...(isAll && { isAll: true as const }),
          ...(folder !== '.' && { folder }),
        }
      : undefined,
  };
}

/** The `.sh` file a shell runs, or the text after `-c`. */
function shellRun(words: readonly string[]): { file?: string; text?: string } {
  for (let i = 1; i < words.length; i += 1) {
    const word = words[i];
    if (!/^[-+]/.test(word)) return word.endsWith('.sh') ? { file: word } : {};
    // It only reads the file.
    if (/^-\w*n/.test(word) || words[i + 1] === 'noexec') return {};
    if (/^-\w*c$/.test(word)) return { text: words[i + 1] };
    if (/^[-+]\w*o$/i.test(word)) i += 1;
  }
  return {};
}

/** The words after what stands before a command. */
function afterPrograms(words: readonly string[]): string[] {
  let i = 0;
  for (; i < words.length; i += 1) {
    if (/^\w+\+?=/.test(words[i])) continue;
    const flags = BEFORE.get(programOf(words[i]));
    if (!flags) break;
    // `command -v x` only looks for it.
    if (words[i] === 'command' && /^-[vV]/.test(words[i + 1] ?? '')) return [];
    while (/^(?:-|\w+=|\d+(?:\.\d+)?[smhd]?$)/.test(words[i + 1] ?? '')) {
      i += 1;
      if (words[i] === '--') break;
      if (flags.includes(words[i])) i += 1;
    }
  }
  return words.slice(i);
}

/** A text to read, and how. */
interface Text {
  text: string;
  /** It ends at the first command that fails (`bash -e`). */
  stops?: boolean;
  folder?: string | null;
  isSure?: boolean;
  isGuess?: true;
}

interface Part {
  words: string[];
  /** `&&`, `|`, a line end; `(` where a `(…)` begins, `)` where it ends. */
  after: string;
  /** In a `$(…)`. */
  isInner: boolean;
  /** The lines after `<<EOF`. */
  input?: string;
}
/** Each command of a text as words, with what follows it. */
function* split(text: string): Generator<Part> {
  let words: string[] = [];
  let word: string | null = null;
  let isQuoted = false;
  /** What is around this place: what ends it, and what it interrupts. */
  const stack: {
    close: string;
    isInner: boolean;
    back?: Part & { word: string; isQuoted: boolean };
  }[] = [];
  let toFile = false;
  let ending: string | undefined;
  const isInner = () => stack.at(-1)?.isInner ?? false;
  const endWord = () => {
    if (word === null) return;
    if (!toFile) words.push(word);
    toFile = false;
    word = null;
  };
  const end = (after: string, input?: string): Part => {
    endWord();
    const part = { words, after, isInner: isInner(), input };
    words = [];
    return part;
  };
  const leave = () => {
    const { back } = stack.pop()!;
    if (back) ({ words, word, isQuoted } = back);
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const next = text[i + 1];
    const add = (part: string) => void (word = (word ?? '') + part);
    if (c === '\\') {
      if (next !== '\n' && next !== undefined) add(next);
      i += 1;
    } else if (c === '"') {
      isQuoted = !isQuoted;
      add('');
    } else if (c === '`' && stack.at(-1)?.close === '`') {
      yield end('');
      leave();
    } else if (c === '`' || ((c === '$' || c === '<') && next === '(')) {
      add('$X');
      const back = { words, word: word!, isQuoted, after: '', isInner: false };
      stack.push({ close: c === '`' ? c : ')', isInner: true, back });
      [words, word, isQuoted] = [[], null, false];
      if (c !== '`') i += 1;
    } else if (isQuoted) add(c);
    else if (c === "'") {
      const to = text.indexOf("'", i + 1);
      if (to < 0) break;
      add(text.slice(i + 1, to));
      i = to;
    } else if (c === '#' && word === null) {
      const to = text.indexOf('\n', i);
      if (to < 0) break;
      i = to - 1;
    } else if (c === '(') {
      yield end('');
      yield { words: [], after: '(', isInner: false };
      stack.push({ close: ')', isInner: isInner() });
    } else if (c === ')') {
      yield end('');
      if (stack.at(-1)?.close !== ')') continue;
      const isGroup = !stack.at(-1)?.back;
      leave();
      if (isGroup) yield { words: [], after: ')', isInner: false };
    } else if (c === '>' || (c === '&' && next === '>')) {
      if (/^\d$/.test(word ?? '')) word = null;
      endWord();
      while (/[>&|]/.test(text[i + 1] ?? '')) i += 1;
      toFile = true;
    } else if (c === '<') {
      endWord();
      const here = /^<<-?[ \t]{0,9}['"]?(\w{1,99})/.exec(
        text.slice(i, i + 120)
      );
      ending ??= here?.[1];
      while (/[<-]/.test(text[i + 1] ?? '')) i += 1;
      toFile = !!here;
    } else if (c === '\n' && ending) {
      const rest = text.slice(i + 1);
      const last = new RegExp(`^[ \\t]{0,99}${ending}$`, 'm').exec(rest);
      yield end(c, rest.slice(0, last?.index ?? 0));
      // Without its end, the lines are read like any others.
      ending = last ? undefined : '';
      if (last) i += last.index + last[0].length;
    } else if (/[\n;|&]/.test(c)) {
      const isTwice = next === c && c !== '\n';
      if (isTwice) i += 1;
      yield end(isTwice ? c + c : c);
    } else if (/\s/.test(c)) endWord();
    else add(c);
  }
  yield end('');
  while (stack.length > 0) {
    leave();
    yield end('');
  }
}

/** `${{ … }}` of a workflow counts as a variable. */
const withoutExpressions = (text: string) =>
  text
    .replace(
      /(?:\$\{\{ {0,9}github\.workspace {0,9}\}\}|\$\{?GITHUB_WORKSPACE\}?)\/?/g,
      './'
    )
    .replace(/\$\{\{[^{}\n]{0,500}\}\}/g, '$X');

const isShell = (word: string) => SHELLS.has(programOf(word));
const isManager = (words: readonly string[]) =>
  MANAGERS.has(programOf(words[0])) ||
  (words[0] === 'bun' && /^(?:run|x)$/.test(words[1]));
/** Programs that run each argument: a command, or the name of a script. */
const SPLITS = /^(?:concurrently|npm-run-all\d?|run-[sp])$/;
/** What an unknown program may run: a shell file, a shell or a script that it
 * names, and each text with spaces. */
function insideOf(words: readonly string[]) {
  const at = [
    (w: string) => /^\S+\.sh$/.test(w),
    (w: string) => w !== '.' && (isShell(w) || isManager([w])),
  ]
    .map((runs) => words.findIndex((w, i) => i > 0 && runs(w)))
    .find((i) => i > 0);
  return {
    words: words.slice(at ?? words.length),
    texts: words.slice(1, MAX_WORDS).filter((w) => /\s/.test(w)),
  };
}

/** So often is a command read that another one runs (`npm exec npm exec x`). */
const MAX_LEVEL = 9;

/** What one command runs: package scripts, a shell file, a text, or itself. */
function readCommand({
  level = 0,
  ...first
}: Pick<Command, 'words' | 'folder' | 'isSure' | 'isGuess'> & {
  level?: number;
}): {
  commands: Command[];
  texts: Text[];
} {
  const commands: Command[] = [];
  const texts: Text[] = [];
  let next = first;
  for (let tries = level; tries < MAX_LEVEL; tries += 1) {
    const own = afterPrograms(next.words);
    if (own.length === 0) break;
    const { folder, isSure, isGuess } = next;
    const place = { folder, isSure, ...(isGuess && { isGuess }) };
    const command: Command = { words: own, ...place };
    const program = programOf(own[0]);
    const read = (text: string | undefined) => {
      if (text) texts.push({ text, ...place, stops: false });
    };
    if (isManager(own)) {
      const { rest, call, args, folder: to } = scriptCall(own, folder);
      if (!call && EXECS.has(rest[0])) {
        const from = rest.findIndex((w, i) => i > 0 && !w.startsWith('-'));
        next = { ...next, words: from < 0 ? [] : rest.slice(from), folder: to };
        continue;
      }
      const other =
        call && program !== 'npm' && level < MAX_LEVEL
          ? readCommand({ words: rest, ...place, level: level + 1 })
          : undefined;
      for (const text of other?.texts ?? []) texts.push(text);
      commands.push({ ...command, call, args, program: other?.commands });
    } else if (program === 'turbo') {
      // Each task is the script of that name, in every package that has it.
      const all = own.slice(1, MAX_WORDS).filter((w) => !RUNS.has(w));
      const isTask = (w: string, i: number) =>
        !w.startsWith('-') && !PACKAGE_FLAGS.has(all[i - 1]);
      const flags = all.filter((w, i) => !isTask(w, i));
      for (const task of all.filter(isTask)) {
        const words = ['pnpm', '-r', ...flags, 'run', task];
        // The package of `web#test` is not looked for.
        const call = task.includes('#')
          ? undefined
          : scriptCall(words, folder).call;
        commands.push({ ...command, call });
      }
    } else if (SPLITS.test(program)) {
      for (const w of own.slice(1, MAX_WORDS).filter((x) => !x.startsWith('-')))
        read(
          program === 'concurrently'
            ? w.replace(/^npm:/, 'npm run ')
            : `npm run ${w}`
        );
    } else if (program === 'eval') read(own.slice(1).join(' '));
    else if (isShell(own[0])) {
      const { text, file } = shellRun(own);
      read(text);
      commands.push({ ...command, file });
    } else if (own[0].endsWith('.sh'))
      commands.push({ ...command, file: own[0] });
    else {
      commands.push(command);
      const inside = RUNS_NO_OTHER.has(program) ? null : insideOf(own);
      if (!inside) break;
      const guess = { folder, isSure: false, isGuess: true as const };
      for (const text of inside.texts) texts.push({ text, ...guess });
      next = { words: inside.words, ...guess };
      continue;
    }
    break;
  }
  return { commands, texts };
}

/** With what `pnpm x` runs where no script has that name. */
export const withPrograms = (commands: readonly Command[]): Command[] =>
  commands.flatMap((c) => [c, ...withPrograms(c.program ?? [])]);

/** The commands `text` runs, in order; those of a text inside a command
 * (`bash -c "…"`) at the end. */
export function commandsIn(first: Pick<Text, 'text' | 'stops'>): Command[] {
  const out: Command[] = [];
  const todo: Text[] = [{ ...first, text: withoutExpressions(first.text) }];
  // The list grows while it is read.
  for (const given of todo) {
    const { text, stops = true, folder = '.', isSure = true, isGuess } = given;
    let here: string | null = folder;
    const outer: (string | null)[] = [];
    let depth = 0;
    let isConditional = false;
    let mayEnd = /\bset\s+\+(?:\w{0,9}e|o\s+errexit)/.test(text);
    /** Their failure is lost when more commands follow. */
    let open: Command[] = [];
    let isNewList = true;
    for (const { words: all, after, isInner, input } of split(text)) {
      if (after === '(') outer.push(here);
      if (after === ')') here = outer.pop() ?? null;
      let from = 0;
      for (; from < all.length; from += 1) {
        const word = all[from];
        if (CLOSES.has(word)) depth -= 1;
        else if (OPENS.has(word)) depth += 1;
        else if (!BETWEEN.has(word)) break;
        if (RUNS_NO_OTHER.has(word)) break;
      }
      const words = all.slice(from);
      if (words.length === 0) continue;
      const { commands, texts } = readCommand({
        words,
        isGuess,
        folder: here,
        isSure:
          isSure &&
          !isInner &&
          !all.includes('!') &&
          depth <= 0 &&
          !isConditional &&
          !mayEnd &&
          !['|', '||', '&'].includes(after),
      });
      if (input && isShell(words[0]))
        texts.push({ ...commands[0], text: input, stops: false });
      out.push(...commands);
      for (const inside of texts) todo.push(inside);
      if (isInner) continue;
      if (/^(?:cd|pushd)$/.test(words[0])) here = goTo(here, words[1]);
      if (words[0] === 'popd') here = null;
      if (isNewList) for (const c of open.splice(0)) c.isSure = false;
      if (after === '&&' || !stops) open.push(...commands);
      if (/^(?:\[\[?|test)$/.test(words[0]) && /&&|\|\|/.test(after))
        isConditional = true;
      // `exit 0`: what follows need not run.
      if (/^(?:exit|return)$/.test(words[0]) && !/[1-9$]/.test(words[1] ?? ''))
        mayEnd = true;
      isNewList = /^[\n;&]?$/.test(after);
      if (isNewList) isConditional = false;
    }
  }
  return out;
}
