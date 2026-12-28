/**
 * Which file uses which, in the languages that are not parsed. File A surely
 * uses file B when a name in A can mean only what B declares: same package, or
 * an import of it. Any other shared name gives a `maybe`. Read from the lexer's
 * output, so comments and strings do not count. Pure.
 */
import path from 'node:path';

import { LANGUAGES } from '../stack/stack';
import { lex, type Lexed } from './lex';

interface Source {
  file: string;
  text: string;
}
/** What a rule reads from one file. */
interface Read {
  /** What other files can name. */
  names: string[];
  /** Its package, as an import would name it. */
  home: string;
  /** What an import calls a package or a name → its full name. */
  imports: Map<string, string>;
  /** Packages whose names it can use as if they were its own. */
  open: string[];
  /** Names with a meaning of their own in this file, such as a variable. */
  own: Set<string>;
}
export interface Unit extends Read {
  file: string;
  language: string;
  lexed: Lexed;
  /** Every name in the code. */
  words: ReadonlySet<string>;
  /** Every dotted name in the code: `ask.Ask`. */
  paths: ReadonlySet<string>;
}
interface Rule {
  /** The file that names the project, where imports start with that name. */
  manifest?: string;
  /** The part of the code whose names count as used. */
  code: (code: string) => string;
  read: (q: { file: string; lexed: Lexed; project: Source | null }) => Read;
}

const LETTER = '\\p{L}\\p{N}_';
const WORD = new RegExp(`[${LETTER}]+`, 'gu');
/** A name, a line end or a sign. */
const TOKEN = new RegExp(`[${LETTER}]+|:=|[=!<>]=|\\n|\\S`, 'gu');
/** Not after a dot, a `$` or a `:`, where a name belongs to something else. */
const PATH = new RegExp(
  `(?<![${LETTER}.$@:])[\\p{L}_][${LETTER}]*(?:\\.[\\p{L}_][${LETTER}]*)*`,
  'gu'
);
/** The longest dotted name looked up. */
const MAX_DEPTH = 20;

const blank = (text: string) => text.replace(/[^\n]/g, ' ');
const dirOf = (file: string) => path.posix.dirname(file);

export const languageOf = (file: string): string | undefined =>
  LANGUAGES.find((l) =>
    l.extensions.includes(path.posix.extname(file).toLowerCase())
  )?.id;

/** The import path of a Go file's folder. Without go.mod no import can be
 * proven to lead here, so the path is one that no import has. */
function goHome(file: string, project: Source | null) {
  const module = /^module[ \t]+"?([^\s"]+)/m.exec(project?.text ?? '')?.[1];
  if (!module || !project) return `./${dirOf(file)}`;
  const below = path.posix.relative(dirOf(project.file), dirOf(file));
  return path.posix.join(module, below);
}
/** The names at file level, also in `const ( … )` and `A, B = 1, 2`. */
function goNames(code: string) {
  const names: string[] = [];
  let inGroup = false;
  for (const line of code.split('\n')) {
    if (/^(?:type|var|const)[ \t]*\(/.test(line)) inGroup = true;
    else if (line.startsWith(')')) inGroup = false;
    const list = inGroup
      ? /^(?:\t| {2,4})([\p{L}_][\p{L}\p{N}_, \t]*)/u.exec(line)
      : /^(?:func|type|var|const)[ \t]+([\p{L}_][\p{L}\p{N}_, \t]*)/u.exec(
          line
        );
    for (const part of list?.[1].split(',') ?? [])
      names.push(part.trim().split(/\s/, 1)[0]);
  }
  // No other file can use these.
  return names.filter((n) => !['', '_', 'init', 'main'].includes(n));
}

/** Go code without its interfaces: a method there looks like a call. */
const goCode = (code: string) =>
  code
    .replace(/\b(?:interface|struct)[ \t]*\{\s?\}/g, blank)
    .replace(/\binterface[ \t]*\{[^{}]*\}/g, blank);
/** Where the declarations start: every import stands before them. */
const goBody = (code: string) => {
  const at = code.search(/^(?:func|type|var|const)\b/m);
  return at < 0 ? code.length : at;
};
function goImports({ code, strings }: Lexed): Pick<Read, 'imports' | 'open'> {
  const imports = new Map<string, string>();
  const open: string[] = [];
  const end = goBody(code);
  for (const { at, text } of strings) {
    if (at > end) break;
    const m =
      /(?:^|[\n;(])[ \t]*(?:import[ \t]+)?(?:([\w.]+)[ \t]+)?["`]$/.exec(
        code.slice(Math.max(0, at - 80), at)
      );
    if (m?.[1] === '.') open.push(text);
    else if (m) imports.set(m[1] ?? path.posix.basename(text), text);
  }
  return { imports, open };
}
/** Variables, fields, keys, parameters and methods. A name with a small letter
 * must also be called each time: variables have such names too. */
function goOwn(code: string) {
  const own = new Set<string>();
  const tokens = code.match(TOKEN) ?? [];
  const isWord = (t: string) => /^[\p{L}_]/u.test(t);
  tokens.forEach((name, i) => {
    const [before, next, after] = [tokens[i - 1], tokens[i + 1], tokens[i + 2]];
    if (!isWord(name) || before === '.') return;
    if (
      [':=', '=', ':'].includes(next) ||
      isWord(next ?? '') ||
      (next === '[' && after === ']') ||
      (next === '*' && isWord(after ?? '')) ||
      (before === ')' && next === '(') ||
      (/^\p{Ll}/u.test(name) && next !== '(' && next !== '.')
    )
      own.add(name);
  });
  return own;
}

const RULES: Readonly<Record<string, Rule>> = {
  go: {
    manifest: 'go.mod',
    code: goCode,
    read: ({ file, lexed, project }) => ({
      ...goImports(lexed),
      names: goNames(lexed.code),
      home:
        goHome(file, project) +
        (/^package[ \t]+\w+_test\b/m.test(lexed.code) ? '_test' : ''),
      own: goOwn(goCode(lexed.code).slice(goBody(lexed.code))),
    }),
  },
};

/** The files of the languages above. `files` also holds their manifests, such
 * as `go.mod`: only those prove which package an import leads to. */
export function unitsOf(files: readonly Source[]): Unit[] {
  const byPath = new Map(files.map((f) => [f.file, f]));
  const nearest = (file: string, name: string) => {
    for (let dir = dirOf(file); ; dir = dirOf(dir)) {
      const found = byPath.get(path.posix.join(dir, name));
      if (found || dir === '.' || dir === '/') return found ?? null;
    }
  };
  return files.flatMap((f) => {
    const language = languageOf(f.file) ?? '';
    const rule = RULES[language];
    if (!rule) return [];
    const lexed = lex(f);
    const project = rule.manifest ? nearest(f.file, rule.manifest) : null;
    const read = rule.read({ file: f.file, lexed, project });
    const unit = { file: f.file, language, lexed, ...read };
    const code = rule.code(lexed.code);
    return [
      {
        ...unit,
        names: [...new Set(read.names)],
        words: new Set(code.match(WORD)),
        paths: new Set(code.match(PATH)),
      },
    ];
  });
}

type Graph = Map<string, string[]>;
const add = (graph: Graph, key: string, file: string) => {
  const files = graph.get(key);
  if (files) files.push(file);
  else graph.set(key, [file]);
};

/** The files each file uses. `maybe` goes through the shared name (`a.go` →
 * `go Ask` → `ask.go`), so a common name does not link every pair of files. */
export function linksOf(units: readonly Unit[]): { sure: Graph; maybe: Graph } {
  const declared: Graph = new Map();
  const maybe: Graph = new Map();
  for (const u of units)
    for (const name of u.names) {
      add(declared, `${u.language} ${u.home}.${name}`, u.file);
      add(maybe, `${u.language} ${name}`, u.file);
    }
  const homes = new Set(units.map((u) => u.home));
  const sure: Graph = new Map();
  for (const from of units) {
    const { file, language, imports, own } = from;
    const open = [from.home, ...from.open.filter((home) => homes.has(home))];
    const found = new Set<string>();
    for (const dotted of from.paths) {
      const [first, ...rest] = dotted.split('.', MAX_DEPTH);
      if (own.has(first)) continue;
      const imported = imports.get(first);
      const starts = imported ? [imported] : open.map((o) => `${o}.${first}`);
      for (let name of starts)
        for (const part of ['', ...rest]) {
          if (part) name += `.${part}`;
          const files = declared.get(`${language} ${name}`) ?? [];
          // Two files with the same name: no telling which one it is.
          if (files.length === 1 && files[0] !== file) found.add(files[0]);
        }
    }
    sure.set(file, [...found].sort());
    const isOwn = new Set(from.names);
    const words = [...from.words].map((w) => (isOwn.has(w) ? '' : w));
    maybe.set(
      file,
      words.map((w) => `${language} ${w}`).filter((key) => maybe.has(key))
    );
  }
  return { sure, maybe };
}

const partsOf = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** Whether `u` names `to` in any way, strings and parts of a name included. */
export function mentions(u: Unit, to: Unit): boolean {
  const said = new Set(partsOf(u.lexed.uncommented));
  const stem = path.posix.basename(to.file).replace(/\.[^.]+$/, '');
  return [stem, ...to.names].some((name) => {
    const parts = partsOf(name);
    return parts.length > 0 && parts.every((p) => said.has(p));
  });
}
