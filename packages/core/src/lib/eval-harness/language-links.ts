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
  read: (q: { file: string; lexed: Lexed; project: Source | null }) => Read;
}

const LETTER = '\\p{L}\\p{N}_';
const WORD = new RegExp(`[${LETTER}]+`, 'gu');
/** Not after a dot, a `$` or a `:`, where a name belongs to something else. */
const PATH = new RegExp(
  `(?<![${LETTER}.$@:])[\\p{L}_][${LETTER}]*(?:\\.[\\p{L}_][${LETTER}]*)*`,
  'gu'
);
/** The longest dotted name looked up. */
const MAX_DEPTH = 20;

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

const RULES: Readonly<Record<string, Rule>> = {
  go: {
    manifest: 'go.mod',
    read: ({ file, lexed, project }) => ({
      names: goNames(lexed.code),
      home:
        goHome(file, project) +
        (/^package[ \t]+\w+_test\b/m.test(lexed.code) ? '_test' : ''),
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
    const { code } = lexed;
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
  const sure: Graph = new Map();
  for (const from of units) {
    const { file, language } = from;
    const found = new Set<string>();
    for (const dotted of from.paths) {
      const [first, ...rest] = dotted.split('.', MAX_DEPTH);
      let name = `${from.home}.${first}`;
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
