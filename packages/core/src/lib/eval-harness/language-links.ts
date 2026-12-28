/**
 * Which file uses which, in the languages that are not parsed. File A surely
 * uses file B when a name in A can mean only what B declares: same package, or
 * an import of it. Any other shared name gives a `maybe`. Read from the lexer's
 * output, so comments and strings do not count. Pure.
 */
import path from 'node:path';

import { LANGUAGES } from '../stack/stack';
import { lex, type Lexed, textBlocks } from './lex';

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
  /** The full names, when `home` is not in front of all of them. */
  declares?: string[];
  /** What an import calls a package or a name → its full name. */
  imports: Map<string, string>;
  /** Packages whose names it can use as if they were its own. */
  open: string[];
  /** Swift: the oldest version of each system that its package is built for. */
  systems?: Readonly<Record<string, number>>;
}
export interface Unit extends Read {
  /** The full names it declares: `app.Ask`. */
  declares: string[];
  /** Every type is declared with its full name, also one inside another. */
  nests: boolean;
  file: string;
  language: string;
  lexed: Lexed;
  /** Names with a meaning of their own in this file, such as a variable. */
  own: ReadonlySet<string>;
  /** Every name in the code. */
  words: ReadonlySet<string>;
  /** Every dotted name in the code: `ask.Ask`. */
  paths: ReadonlySet<string>;
  /** The code those names are read from, without its import statements. */
  body: string;
}
interface Rule {
  /** The file that names the project, where imports start with that name. */
  manifest?: string;
  /** `q string` in Go, `String q` in Java; none when a sign is between them. */
  order?: 'name type' | 'type name';
  nests?: true;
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
/** A name, a sign, or a line end with the space after it. */
const TOKEN = new RegExp(`[${LETTER}]+|:=|[=-]>|[=!<>]=|\\n\\s*|\\S`, 'gu');
/** Not after a dot, a `$` or a `:`, where a name belongs to something else. */
export const PATH = new RegExp(
  `(?<![${LETTER}.$@:])[\\p{L}_][${LETTER}]*(?:\\.[\\p{L}_][${LETTER}]*)*`,
  'gu'
);
/** The longest dotted name looked up. */
const MAX_DEPTH = 20;

const lastOf = (name: string) => name.replace(/^.*\./, '');
const blank = (text: string) => text.replace(/[^\n]/g, ' ');
const dirOf = (file: string) => path.posix.dirname(file);

export const languageOf = (file: string): string | undefined =>
  LANGUAGES.find((l) =>
    l.extensions.includes(path.posix.extname(file).toLowerCase())
  )?.id;

/** Code without the strings the lexer does not know, such as `%w[a b]`. */
const withoutLiterals = (code: string, opening: string) =>
  code.replace(
    new RegExp(
      `${opening}(?:\\([^()]{0,2000}\\)|\\[[^[\\]]{0,2000}\\]|\\{[^{}]{0,2000}\\}|<[^<>]{0,2000}>|\\|[^|\\n]*\\||/(?:\\\\.|[^/\\\\\\n])*/)`,
      'g'
    ),
    blank
  );
/** Code without raw strings with signs around them: `#"…"#`, `r##"…"##`. */
function withoutRawStrings({ code, uncommented }: Lexed) {
  let out = '';
  let from = 0;
  const unclosed = new Set<string>();
  for (const m of uncommented.matchAll(/(?<!#)(#+)"/g)) {
    const close = `"${m[1]}`;
    if (m.index < from || unclosed.has(close)) continue;
    const end = uncommented.indexOf(close, m.index + m[0].length);
    if (end < 0) unclosed.add(close);
    else {
      out += code.slice(from, m.index) + blank(code.slice(m.index, end));
      from = end + close.length;
      out += blank(close);
    }
  }
  return out + code.slice(from);
}

/** The strings that `pattern` stands before, with what it caught. */
const stringsAfter = ({ code, strings }: Lexed, pattern: RegExp) =>
  strings.flatMap(({ at, end, text }) => {
    const m = pattern.exec(code.slice(Math.max(0, at - 80), at));
    return m ? [{ text, end, caught: m[1] }] : [];
  });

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
 * call. An interface ends at its own closing brace, not at the first one. */
function goCode(code: string) {
  const start = goBody(code);
  let out = '';
  let from = start;
  let depth = 0;
  for (const m of code.matchAll(/\binterface[ \t]*\{|[{}]/g)) {
    if (m.index < start) continue;
    if (depth > 0) {
      depth += m[0] === '}' ? -1 : 1;
      if (depth > 0) continue;
      out += blank(code.slice(from, m.index));
      from = m.index;
    } else if (m[0].length > 1) {
      out += code.slice(from, m.index);
      from = m.index;
      depth = 1;
    }
  }
  const rest = code.slice(from);
  return blank(code.slice(0, start)) + out + (depth > 0 ? blank(rest) : rest);
}
/** Where the declarations start: every import stands before them. */
const goBody = (code: string) => {
  const at = code.search(/^(?:func|type|var|const)\b/m);
  return at < 0 ? code.length : at;
};
function goImports(lexed: Lexed): Pick<Read, 'imports' | 'open'> {
  const imports = new Map<string, string>();
  const open: string[] = [];
  const end = goBody(lexed.code);
  const strings = lexed.strings.filter(({ at }) => at <= end);
  for (const { text, caught } of stringsAfter(
    { ...lexed, strings },
    /(?:^|[\n;(])[ \t]*(?:import[ \t]+)?(?:([\w.]+)[ \t]+)?["`]$/
  ))
    if (caught === '.') open.push(text);
    else imports.set(caught ?? path.posix.basename(text), text);
  return { imports, open };
}

/** Words that can stand before the use of a name; after any other word, the
 * name is being declared. */
const BEFORE_A_USE = new Set(
  (
    'new return throw throws yield await is as in out ref typeof instanceof ' +
    'extends implements with by when case and or not else import static ' +
    'public private protected internal final abstract sealed readonly const ' +
    'override virtual async late required using on'
  ).split(' ')
);
/** Words that declare the name after them. */
const DECLARES = new Set(
  (
    'class interface trait enum struct type function fn const static let mut ' +
    'mod def module defmodule func var protocol actor typealias'
  ).split(' ')
);
/** Words that can have type parameters after them or after their name. */
const TYPED = new Set([...DECLARES, 'record', 'fun', 'static']);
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
  // In Kotlin, a call inside these can be a method of the object they open.
  const opensObject =
    /\.kts?$/.test(file) &&
    /\b(?:with[ \t]*\(|(?:apply|run)[ \t]*\{)/.test(code);
  // `class AskTest < Minitest::Test`
  const isRuby = file.endsWith('.rb');
  // Inside `enum A { … }` and `class A< … >` a name is declared, not used.
  let list: '' | 'enum' | 'members' | 'parameters' = '';
  let last = '';
  tokens.forEach((name, i) => {
    const previous = last;
    if (name[0] !== '\n') last = name;
    if (name === 'enum') list = 'enum';
    else if (name === '{') list = list === 'enum' ? 'members' : '';
    else if (
      name === '<' &&
      !isRuby &&
      [previous, tokens[i - 2] ?? ''].some((word) => TYPED.has(word))
    )
      list = 'parameters';
    else if (name === '}' || (name === ';' && order)) list = '';
    else if (name === '>' && list === 'parameters') list = '';
    const isListed =
      (list === 'members' && ['{', ',', 'case'].includes(previous)) ||
      (list === 'parameters' && ['<', ','].includes(previous));
    const [before, next, after] = [tokens[i - 1], tokens[i + 1], tokens[i + 2]];
    if (!isWord(name) || before === '.' || before === '$') return;
    const isCall = next === '(';
    const isDeclared =
      order === 'name type'
        ? isWord(next) ||
          (next === '[' && after === ']') ||
          (next === '*' && isWord(after)) ||
          (before === ')' && isCall)
        : order === 'type name' &&
          next !== '.' &&
          ((isWord(before) &&
            !BEFORE_A_USE.has(before) &&
            // `@Mock Ask ask` uses `Ask`.
            tokens[i - 2] !== '@') ||
            (isCall && ['>', ']', '?'].includes(before)) ||
            (isCall && callsWithNew && before !== 'new'));
    const isNamed = !order && next !== '.' && DECLARES.has(before);
    const isVariable =
      /^\p{Ll}/u.test(name) && next !== '.' && (!isCall || opensObject);
    if (
      [':=', '=', ':'].includes(next) ||
      isListed ||
      isDeclared ||
      isNamed ||
      isVariable
    )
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
/** The class that holds the functions of a Kotlin file for Java: `ask.kt` →
 * `AskKt`, `2fa.kt` → `_2faKt`. */
export const kotlinClassOf = (file: string) =>
  `${path.posix
    .basename(file, '.kt')
    .replace(/[^\p{L}\d]/gu, '_')
    .replace(/^(?=\d)/, '_')
    .replace(/^./u, (first) => first.toUpperCase())}Kt`;
/** A function in no class, which starts at the edge, with the words before it. */
const KOTLIN_FUNCTION =
  /^((?:@?[\w.]+(?:\([^()\n]*\))?[ \t]+)*?)fun[ \t]+(?!interface\b)/gm;
function readJvm({ file, lexed: { code } }: { file: string; lexed: Lexed }) {
  const imports = new Map<string, string>();
  const open: string[] = [];
  for (const [, name, all, alias] of code.matchAll(
    /^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+?)(?:\.([*_])|[ \t]+as[ \t]+(\w+))?[ \t;\r]*$/gm
  ))
    if (all) open.push(name);
    else imports.set(alias ?? lastOf(name), name);
  const declared = /^[ \t]*package[ \t]+([\w.]+)/m;
  // With no package, `src/main/java` and `src/test/java` are one place.
  const folder = dirOf(file).replace(/\bsrc\/(?:main|test)\/\w+/, 'src');
  const names = jvmNames(code);
  const isForJava =
    file.endsWith('.kt') &&
    [...code.matchAll(KOTLIN_FUNCTION)].some((m) => !/\bprivate\b/.test(m[1]));
  return {
    names: isForJava ? [...names, kotlinClassOf(file)] : names,
    home: declared.exec(code)?.[1] ?? `./${folder}`,
    imports,
    open,
    code: code.replace(declared, blank),
  };
}

const NAMESPACE = /^[ \t]*namespace[ \t]+([\w.]+)/gm;
/** The namespace of a file, '' when it has none. Of two in one file, no
 * telling which one holds a name, so no import leads there. */
function namespaceOf({ file, code }: { file: string; code: string }) {
  const homes = new Set([...code.matchAll(NAMESPACE)].map((m) => m[1]));
  return homes.size > 1 ? `./${file}` : ([...homes][0] ?? '');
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
  const home = namespaceOf({ file, code });
  // The namespaces around it are open too, up to the one with no name.
  const parts = home.startsWith('./') ? [''] : home.split('.', MAX_DEPTH);
  const around = parts.map((_, i) => parts.slice(0, i).join('.'));
  return {
    names: dotnetNames(code),
    home,
    imports,
    open: [...open, ...around],
    code: code.replace(NAMESPACE, blank),
  };
}

/** Code without its text blocks (`<<<EOT`), which the lexer does not know. */
export function withoutTextBlocks({
  file,
  lexed,
}: {
  file: string;
  lexed: Lexed;
}) {
  let out = '';
  for (const { at, end } of textBlocks(file, lexed))
    out += lexed.code.slice(out.length, at) + blank(lexed.code.slice(at, end));
  return out + lexed.code.slice(out.length);
}
/** Only what stands between `<?php` and `?>`. */
function phpOnly(code: string) {
  let out = '';
  for (let at = 0; at < code.length;) {
    const start = code.indexOf('<?', at);
    if (start < 0) return out + blank(code.slice(at));
    const close = code.indexOf('?>', start);
    const end = close < 0 ? code.length : close + 2;
    out += blank(code.slice(at, start)) + code.slice(start, end);
    at = end;
  }
  return out;
}
/** `{Ask, Total as T}` after a package: what each name stands for. */
const inGroup = (prefix: string, list: string) =>
  list.split(',').map((part): [string, string] => {
    const [name, alias] = part.trim().split(/\s+as\s+/);
    return [alias ?? lastOf(name), prefix ? `${prefix}.${name}` : name];
  });

const phpNames = outerNames(
  '(?:class|interface|trait|enum|function|const)[ \\t]+'
);
function readPhp({ file, lexed }: { file: string; lexed: Lexed }) {
  // One sign for `A\B`, `A::b` and `$a->b`.
  const code = phpOnly(withoutTextBlocks({ file, lexed }))
    // `\A\B` is the full name. `\B` alone belongs to no namespace.
    .replace(/(?<![\w\\])\\(?=\w+\\)/g, ' ')
    .replace(/\\|::|\??->/g, '.');
  const imports = new Map<string, string>();
  for (const [, name, alias] of code.matchAll(
    /^use[ \t]+(?:(?:function|const)[ \t]+)?\.?([\w.]+)(?:[ \t]+as[ \t]+(\w+))?[ \t]*;/gm
  ))
    imports.set(alias ?? lastOf(name), name);
  for (const [, prefix, list] of code.matchAll(
    /^use[ \t]+(?:(?:function|const)[ \t]+)?\.?([\w.]+)\.\{([^{}]{0,2000})\}/gm
  ))
    for (const [name, full] of inGroup(prefix, list)) imports.set(name, full);
  return {
    names: phpNames(code),
    home: namespaceOf({ file, code }),
    imports,
    open: [],
    code: code.replace(NAMESPACE, blank),
  };
}

/** Types with the names of those around them, by their indentation. */
function nestedNames(code: string, declaration: RegExp) {
  const around: { depth: number; name: string }[] = [];
  const found: { name: string; isModule: boolean }[] = [];
  const wraps = new Set<string>();
  for (const [, indent, kind, own] of code.matchAll(declaration)) {
    while (around.length && around[around.length - 1].depth >= indent.length)
      around.pop();
    const outer = around[around.length - 1]?.name ?? '';
    const name = `${outer}.${own}`;
    wraps.add(outer);
    around.push({ depth: indent.length, name });
    found.push({ name, isModule: kind === 'module' });
  }
  return found.map((f) => ({ ...f, wraps: wraps.has(f.name) }));
}

const RUBY_ENDS = /^__END__\r?$/m;
function readRuby({ file, lexed }: { file: string; lexed: Lexed }) {
  const blocks = withoutTextBlocks({ file, lexed });
  const strings = withoutLiterals(blocks, '%[wWiIqQr]?');
  // A `/` after a sign or one of these words starts a pattern, no division.
  const code = strings
    .replace(
      /((?:^|[(,=~|&![{]|\b(?:if|unless|when|and|or|not|return))[ \t]{0,9})\/(?:\\.|[^/\\\n])+\//gm,
      blank
    )
    .split(RUBY_ENDS, 1)[0]
    .replace(/::|&\./g, '.');
  const types = nestedNames(
    code,
    /^([ \t]*)(class|module)[ \t]+((?:\w+\.)*\w+)/gm
  );
  const methods = [...code.matchAll(/^def[ \t]+(\w+)(?![\w?!=.])/gm)];
  const near = stringsAfter(
    lexed,
    /(?:^|\n)[ \t]*require(_relative)?[ \t(]*["']$/
  ).flatMap(({ text, caught }) =>
    // Ruby's test tools look for a plain name in these folders.
    (caught ? [dirOf(file)] : ['lib', 'spec', 'test', '.']).map((dir) =>
      path.posix.join(dir, text.replace(/\.rb$/, ''))
    )
  );
  return {
    names: [],
    home: '',
    declares: [
      // A module around other types is written in many files: it proves nothing.
      ...types.filter((t) => !t.isModule || !t.wraps).map((t) => t.name),
      // A method outside a class is there only for who loads the file.
      ...methods.map((m) => `${file.replace(/\.rb$/, '')}.${m[1]}`),
    ],
    imports: new Map<string, string>(),
    open: [...types.map((t) => t.name), ...near],
    code,
  };
}
function readElixir({ lexed }: { lexed: Lexed }) {
  const code = withoutLiterals(lexed.code, '~[a-zA-Z]+');
  const imports = new Map<string, string>();
  for (const [, name, alias] of code.matchAll(
    /^[ \t]*alias[ \t]+([\w.]+)(?:,[ \t]*as:[ \t]*(\w+))?[ \t]*\r?$/gm
  ))
    imports.set(alias ?? lastOf(name), `.${name}`);
  for (const [, prefix, list] of code.matchAll(
    /^[ \t]*alias[ \t]+([\w.]+)\.\{([^{}]{0,2000})\}/gm
  ))
    for (const [name, full] of inGroup(`.${prefix}`, list))
      imports.set(name, full);
  const types = nestedNames(
    code,
    /^([ \t]*)(defmodule)[ \t]+((?:\w+\.)*\w+)/gm
  );
  return {
    names: [],
    home: '',
    declares: types.map((t) => t.name),
    imports,
    open: [],
    code,
  };
}

const rustNames = outerNames(
  '(?:fn|struct|enum|union|trait|type|static(?:[ \\t]+mut)?|const(?![ \\t]+(?:fn|async|unsafe|extern)))[ \\t]+'
);
/** The module of a Rust file and its crate. A test, an example or a program is
 * a crate of its own: it sees the others only through an import. */
function rustHome(file: string, project: Source | null) {
  const own = project?.text.split(/^\[package\]/m)[1]?.split(/^\[/m)[0];
  const name = /^name[ \t]*=[ \t]*"([^"\n]+)"/m.exec(own ?? '')?.[1];
  // Without Cargo.toml no import can be proven to lead to this crate.
  const crate = name?.replaceAll('-', '_') ?? './crate';
  const inside = path.posix.relative(dirOf(project?.file ?? 'a'), file);
  const parts = inside.replace(/\.rs$/, '').split('/');
  if (parts.shift() !== 'src' || parts[0] === 'bin')
    return { crate: `./${file}`, home: `./${file}` };
  if (/^(?:mod|lib|main)$/.test(parts[parts.length - 1])) parts.pop();
  return { crate, home: [crate, ...parts].join('.') };
}
function readRust({
  file,
  lexed,
  project,
}: {
  file: string;
  lexed: Lexed;
  project: Source | null;
}) {
  const code = withoutRawStrings(lexed).replaceAll('::', '.');
  const { crate, home } = rustHome(file, project);
  const imports = new Map([['crate', crate]]);
  const open: string[] = [];
  const parents: Record<string, string> = {
    crate,
    self: home,
    super: home.replace(/\.[^.]*$/, ''),
  };
  for (const [, indent, used] of code.matchAll(
    /^([ \t]*)(?:pub(?:\([^()\n]*\))?[ \t]+)?use[ \t]+([^;]{1,1000});/gm
  )) {
    // Inside `mod tests`, `super` is this file.
    if (indent && /^(?:super|self)\b/.test(used)) continue;
    const full = used.trim().replace(/^\w+/, (word) => parents[word] ?? word);
    const group = /^([^{]*)\.\{([^{}]*)\}$/.exec(full);
    // A group inside a group is not followed.
    if (!group && full.includes('{')) continue;
    for (const [name, target] of inGroup(group?.[1] ?? '', group?.[2] ?? full))
      if (target.endsWith('.*')) open.push(target.slice(0, -2));
      else if (name === 'self')
        imports.set(lastOf(group?.[1] ?? ''), group?.[1] ?? '');
      else imports.set(name, target);
  }
  return { names: rustNames(code), home, imports, open, code };
}

const swiftNames = outerNames(
  '(?:class|struct|enum|protocol|actor|typealias|func|let|var)[ \\t]+'
);
/** The module of a Swift file: its folder under `Sources` or `Tests`, else the
 * top folder, as Xcode names them. */
const swiftHome = (file: string) =>
  (
    /(?:^|\/)(?:Sources|Tests)\/([^/]+)\//.exec(file)?.[1] ??
    (file.includes('/') ? file.split('/', 1)[0] : '.')
  ).replaceAll(' ', '_');
const SWIFT_IMPORT =
  /^[ \t]*(?:@\w+(?:\([^()\n]*\))?[ \t]+)*import[ \t]+(?:(?:class|struct|enum|protocol|func|let|var|typealias)[ \t]+)?(\w+)/gm;

const dartTypes = outerNames(
  '(?:extension[ \\t]+type|mixin[ \\t]+class|class|mixin|enum|extension|typedef)[ \\t]+'
);
/** `Future<int> ask(`, `final a =`: a type or a word, then the name. */
const DART_NAME = /^[\w<][\w<>?,. \t]*[ \t](\w+)[ \t]*(?:\(|=>|=(?!=)|(?=<))/gm;
/** The scanned file an import leads to; null for a package from elsewhere. */
function dartTarget({
  file,
  target,
  project,
}: {
  file: string;
  target: string;
  project: Source | null;
}) {
  const [, name, below] = /^package:(\w+)\/(.*)$/.exec(target) ?? [];
  if (!name)
    return target.includes(':') ? null : path.posix.join(dirOf(file), target);
  const own = /^name:[ \t]*["']?(\w+)/m.exec(project?.text ?? '')?.[1];
  return project && own === name
    ? path.posix.join(dirOf(project.file), 'lib', below)
    : null;
}
function readDart({
  file,
  lexed,
  project,
}: {
  file: string;
  lexed: Lexed;
  project: Source | null;
}) {
  const { code } = lexed;
  const imports = new Map<string, string>();
  const open: string[] = [];
  for (const { text, end } of stringsAfter(
    lexed,
    /(?:^|\n)[ \t]*import[ \t]+["']$/
  )) {
    const home = dartTarget({ file, target: text, project });
    const rest = code.slice(end + 1, end + 500).split(';', 1)[0];
    // What `hide` leaves out is not told apart from the rest.
    if (!home || /\bhide\b/.test(rest)) continue;
    const prefix = /\bas\s+(\w+)/.exec(rest)?.[1];
    const shown = /\bshow\b([\w\s,]*)/.exec(rest)?.[1];
    if (prefix) imports.set(prefix, home);
    else if (shown)
      for (const name of shown.match(/\w+/g) ?? [])
        imports.set(name, `${home}.${name}`);
    else open.push(home);
  }
  const names = [...code.matchAll(DART_NAME)].map((m) => m[1]);
  // Each file is a library of its own.
  return { names: [...dartTypes(code), ...names], home: file, imports, open };
}

/** `platforms: [.macOS(.v14), .iOS("17.0")]`: 14 and 17. */
const systemsOf = ({ text }: Source) =>
  Object.fromEntries(
    [
      ...(/\bplatforms:\s*\[([^\]]*)/.exec(text)?.[1] ?? '').matchAll(
        /\.(\w+)\(\s*(?:\.v|")(\d+)/g
      ),
    ].map(([, system, version]) => [system, Number(version)])
  );
function readSwift({
  file,
  lexed,
  project,
}: {
  file: string;
  lexed: Lexed;
  project: Source | null;
}) {
  const code = withoutRawStrings(lexed);
  return {
    names: swiftNames(code),
    home: swiftHome(file),
    imports: new Map<string, string>(),
    open: [...code.matchAll(SWIFT_IMPORT)].map((m) => m[1]),
    systems: project ? systemsOf(project) : {},
    code,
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
  ruby: { nests: true, read: readRuby },
  elixir: { nests: true, importLine: /^[ \t]*alias\b.*$/gm, read: readElixir },
  rust: {
    manifest: 'Cargo.toml',
    importLine: /^[ \t]*(?:pub(?:\([^()\n]*\))?[ \t]+)?use[ \t][^;]*/gm,
    read: readRust,
  },
  swift: {
    manifest: 'Package.swift',
    read: readSwift,
  },
  dart: {
    manifest: 'pubspec.yaml',
    order: 'type name',
    importLine: /^[ \t]*import\b[^;]*/gm,
    read: readDart,
  },
  php: { importLine: /^use\b[^;(]*/gm, read: readPhp },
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
    // No other file can use the three names left out here.
    const declares = (
      read.declares ?? read.names.map((name) => `${read.home}.${name}`)
    ).filter((name) => !['_', 'init', 'main'].includes(lastOf(name)));
    const body = rule.importLine ? code.replace(rule.importLine, blank) : code;
    return [
      {
        ...read,
        file: f.file,
        language,
        lexed,
        names: [...new Set(declares.map(lastOf))],
        declares: [...new Set(declares)],
        nests: rule.nests ?? false,
        own: ownNames({ code: body, order: rule.order, file: f.file }),
        words: new Set(lexed.code.match(WORD)),
        paths: new Set(code.match(PATH)),
        body,
      },
    ];
  });
}

type Graph = Map<string, string[]>;
/** For each file, the dotted names in it that lead to another one. */
type Through = Map<string, ReadonlyMap<string, string>>;
const add = (graph: Graph, key: string, file: string) => {
  const files = graph.get(key);
  if (files) files.push(file);
  else graph.set(key, [file]);
};

/** The files each file uses. `maybe` goes through the shared name (`a.go` →
 * `go Ask` → `ask.go`), so a common name does not link every pair of files. */
export function linksOf(units: readonly Unit[]): {
  sure: Graph;
  maybe: Graph;
  through: Through;
} {
  const declared: Graph = new Map();
  const maybe: Graph = new Map();
  const homes = new Set<string>();
  for (const u of units) {
    for (const name of u.names) add(maybe, `${u.language} ${name}`, u.file);
    for (const name of u.declares) {
      add(declared, `${u.language} ${name}`, u.file);
      homes.add(name.slice(0, name.lastIndexOf('.')));
    }
  }
  /** The files that declare the longest part of `start.a.b` there is. */
  const filesOf = (from: Unit, start: string, rest: readonly string[]) => {
    let name = start;
    let found: string[] = [];
    for (let i = 0; i <= rest.length; i++) {
      if (i > 0) name += `.${rest[i - 1]}`;
      const files = declared.get(`${from.language} ${name}`);
      // `Shop.Ask.Total` is another type than `Shop.Ask`, with its own file.
      const isOther = from.nests && /^\p{Lu}\w*\p{Ll}/u.test(rest[i] ?? '');
      if (files) found = isOther ? [] : files;
    }
    return found;
  };
  const sure: Graph = new Map();
  const through: Through = new Map();
  for (const from of units) {
    const { file, language, imports, own } = from;
    const open = [from.home, ...from.open.filter((home) => homes.has(home))];
    const found = new Map<string, string>();
    for (const dotted of from.paths) {
      const [first, ...rest] = dotted.split('.', MAX_DEPTH);
      if (own.has(first)) continue;
      const imported = imports.get(first);
      const starts = imported ? [imported] : open.map((o) => `${o}.${first}`);
      // The full name, written out.
      if (!imported && rest.length > 0) starts.push(first);
      let files = starts.flatMap((start) => filesOf(from, start, rest));
      // `import static app.Ask.ask` uses what `app.Ask` declares.
      if (imported && files.length === 0 && !from.nests)
        files = filesOf(from, imported.replace(/\.[^.]*$/, ''), []);
      // Two files with the same name: no telling which one it is.
      if (new Set(files).size === 1 && files[0] !== file)
        found.set(dotted, files[0]);
    }
    through.set(file, found);
    sure.set(file, [...new Set(found.values())].sort());
    const isOwn = new Set(from.names);
    const words = [...from.words].map((w) => (isOwn.has(w) ? '' : w));
    maybe.set(
      file,
      words.map((w) => `${language} ${w}`).filter((key) => maybe.has(key))
    );
  }
  return { sure, maybe, through };
}

const partsOf = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
/** What each file says, cut into parts once: every AI call asks each test. */
const SAID = new WeakMap<Unit, ReadonlySet<string>>();
function saidIn(u: Unit): ReadonlySet<string> {
  const said = SAID.get(u) ?? new Set(partsOf(u.lexed.uncommented));
  SAID.set(u, said);
  return said;
}
/** Whether `u` names `to` in any way, strings and parts of a name included. */
export function mentions(u: Unit, to: Unit): boolean {
  const said = saidIn(u);
  const stem = path.posix.basename(to.file).replace(/\.[^.]+$/, '');
  return [stem, ...to.names].some((name) => {
    const parts = partsOf(name);
    return parts.length > 0 && parts.every((p) => said.has(p));
  });
}

/** A mark of a test in Rust, which keeps tests inside the code file. */
const TEST_MARK = /#\[\s*(?:\w+::)*(?:test|rstest|test_case)\s*[\](]/;
export const holdsTests = (u: Unit) =>
  u.language === 'rust' && TEST_MARK.test(u.lexed.code);
