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
}
export interface Unit extends Read {
  file: string;
  language: string;
  lexed: Lexed;
  /** Names with a meaning of their own in this file, such as a variable. */
  own: ReadonlySet<string>;
  /** Every name in the code. */
  words: ReadonlySet<string>;
  /** Every dotted name in the code: `ask.Ask`. */
  paths: ReadonlySet<string>;
}
interface Rule {
  /** The file that names the project, where imports start with that name. */
  manifest?: string;
  /** `q string` in Go, `String q` in Java; none when a sign is between them. */
  order?: 'name type' | 'type name';
  /** Its import statements. */
  importLine?: RegExp;
  /** `code` is the part whose names count as used; all of it when left out. */
  read: (q: {
    file: string;
    lexed: Lexed;
    project: Source | null;
  }) => Read & { code?: string };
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
  return names.filter((n) => n !== '');
}

/** Go code without its imports and interfaces: a method there looks like a
 * call. */
const goCode = (code: string) =>
  blank(code.slice(0, goBody(code))) +
  code
    .slice(goBody(code))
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

/** Words that can stand before the use of a name; after any other word, the
 * name is being declared. */
const BEFORE_A_USE = new Set(
  (
    'new return throw throws yield await is as in out ref typeof instanceof ' +
    'extends implements with by when case and or not else import static ' +
    'public private protected internal final abstract sealed readonly const ' +
    'override virtual async late required using'
  ).split(' ')
);
/** Variables, fields, keys, parameters and methods. A name with a small letter
 * must also be called each time: variables have such names too. */
function ownNames({
  code,
  order,
  file,
}: Pick<Rule, 'order'> & { code: string; file: string }) {
  const own = new Set<string>();
  const tokens = code.match(TOKEN) ?? [];
  const isWord = (t = '') => /^[\p{L}_]/u.test(t);
  // There an object needs `new`, so `Ask(` alone is a method.
  const callsWithNew = /\.(?:java|cs)$/.test(file);
  tokens.forEach((name, i) => {
    const [before, next, after] = [tokens[i - 1], tokens[i + 1], tokens[i + 2]];
    if (!isWord(name) || before === '.') return;
    const isCall = next === '(';
    const isDeclared =
      order === 'name type'
        ? isWord(next) ||
          (next === '[' && after === ']') ||
          (next === '*' && isWord(after)) ||
          (before === ')' && isCall)
        : order === 'type name' &&
          next !== '.' &&
          ((isWord(before) && !BEFORE_A_USE.has(before)) ||
            (isCall && ['>', ']', '?'].includes(before)) ||
            (isCall && callsWithNew && before !== 'new'));
    const isVariable = /^\p{Ll}/u.test(name) && !isCall && next !== '.';
    if ([':=', '=', ':'].includes(next) || isDeclared || isVariable)
      own.add(name);
  });
  return own;
}

/** Reads the names on the outermost level of a file. What is inside a type can
 * only be named through that type. */
function outerNames(kinds: string) {
  const modifiers = `(?:@?[${LETTER}.]+(?:\\([^()\\n]*\\))?[ \\t]+)*?`;
  const declaration = new RegExp(
    `^([ \\t]*)${modifiers}(?:${kinds})([${LETTER}]+)(?![${LETTER}.])`,
    'gmu'
  );
  return (code: string) => {
    const found = [...code.matchAll(declaration)];
    const depth = found.reduce((d, m) => Math.min(d, m[1].length), Infinity);
    return found.filter((m) => m[1].length === depth).map((m) => m[2]);
  };
}

const jvmNames = outerNames(
  `(?:enum[ \\t]+class|fun[ \\t]+interface|class|interface|object|record|enum|trait|typealias|type|val|var|(?:fun|def)(?:[ \\t]*<[^<>\\n]*>)?)[ \\t]+(?:[${LETTER}]+\\.)?`
);
function readJvm({ file, lexed: { code } }: { file: string; lexed: Lexed }) {
  const imports = new Map<string, string>();
  const open: string[] = [];
  for (const [, name, all, alias] of code.matchAll(
    /^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+?)(?:\.([*_])|[ \t]+as[ \t]+(\w+))?[ \t;\r]*$/gm
  ))
    if (all) open.push(name);
    else imports.set(alias ?? name.replace(/^.*\./, ''), name);
  const declared = /^[ \t]*package[ \t]+([\w.]+)/m;
  // With no package, `src/main/java` and `src/test/java` are one place.
  const folder = dirOf(file).replace(/\bsrc\/(?:main|test)\/\w+/, 'src');
  return {
    names: jvmNames(code),
    home: declared.exec(code)?.[1] ?? `./${folder}`,
    imports,
    open,
    code: code.replace(declared, blank),
  };
}

const dotnetNames = outerNames(
  '(?:record[ \\t]+(?:class|struct)|class|interface|record|struct|enum|module|type)[ \\t]+'
);
function readDotnet({ file, lexed: { code } }: { file: string; lexed: Lexed }) {
  const imports = new Map<string, string>();
  const open: string[] = [];
  for (const [, alias, name] of code.matchAll(
    /^[ \t]*(?:global[ \t]+)?(?:using|open)[ \t]+(?:(\w+)[ \t]*=[ \t]*)?([\w.]+)[ \t]*(?:;|\r?$)/gm
  ))
    if (alias) imports.set(alias, name);
    else open.push(name);
  const declared = /^[ \t]*namespace[ \t]+([\w.]+)/gm;
  const homes = [...new Set([...code.matchAll(declared)].map((m) => m[1]))];
  // Of two namespaces in one file, no telling which one holds a name.
  const home = homes.length > 1 ? `./${file}` : (homes[0] ?? '');
  // The namespaces around it are open too, up to the one with no name.
  const parts = homes.length === 1 ? home.split('.', MAX_DEPTH) : [''];
  const around = parts.map((_, i) => parts.slice(0, i).join('.'));
  return {
    names: dotnetNames(code),
    home,
    imports,
    open: [...open, ...around],
    code: code.replace(declared, blank),
  };
}

const RULES: Readonly<Record<string, Rule>> = {
  go: {
    manifest: 'go.mod',
    order: 'name type',
    read: ({ file, lexed, project }) => ({
      ...goImports(lexed),
      names: goNames(lexed.code),
      home:
        goHome(file, project) +
        (/^package[ \t]+\w+_test\b/m.test(lexed.code) ? '_test' : ''),
      code: goCode(lexed.code),
    }),
  },
  jvm: {
    order: 'type name',
    importLine: /^[ \t]*import\b.*$/gm,
    read: readJvm,
  },
  dotnet: {
    order: 'type name',
    importLine: /^[ \t]*(?:global[ \t]+)?(?:using|open)[ \t][^;(\n]*/gm,
    read: readDotnet,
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
    const { code = lexed.code, ...read } = rule.read({
      file: f.file,
      lexed,
      project,
    });
    const body = rule.importLine ? code.replace(rule.importLine, blank) : code;
    return [
      {
        ...read,
        file: f.file,
        language,
        lexed,
        // No other file can use the three names left out here.
        names: [...new Set(read.names)].filter(
          (n) => !['_', 'init', 'main'].includes(n)
        ),
        own: ownNames({ code: body, order: rule.order, file: f.file }),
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
      // `import static app.Ask.ask` uses what `app.Ask` declares.
      const starts = imported
        ? [imported, imported.replace(/\.[^.]*$/, '')]
        : open.map((o) => `${o}.${first}`);
      // The full name, written out.
      if (!imported && rest.length > 0) starts.push(first);
      const files = new Set<string>();
      for (let name of starts)
        for (const part of ['', ...rest]) {
          if (part) name += `.${part}`;
          for (const f of declared.get(`${language} ${name}`) ?? [])
            files.add(f);
        }
      // Two files with the same name: no telling which one it is.
      if (files.size === 1) for (const f of files) if (f !== file) found.add(f);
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
