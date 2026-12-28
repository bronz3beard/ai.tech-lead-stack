/**
 * The import graph of a repository's Python files, in the shape of
 * `import-graph.ts`, from the lexer's output (no parser). An import that may
 * lead to a file here but cannot be placed is recorded, never dropped. Pure.
 */
import path from 'node:path';

import { type Lexed } from './lex';

export interface PythonFile {
  file: string;
  lexed: Lexed;
}

interface Imported {
  /** 0 for `import a`, 1 for `from . import a`, 2 for `from .. import a`. */
  dots: number;
  module: string[];
  /** The names after `import` in a `from` statement. */
  names: string[];
  /** What the file calls each of them, or the module without a `from`. */
  locals: string[];
}
/** A name that an import gives to something. */
export interface Bound {
  /** `*` for every name of a module. */
  local: string;
  /** The files here it may be from, and its name there; null for the file
   * itself. */
  to: { file: string; name: string | null }[];
  /** Whether it is from this repository, but not found in it. */
  isLost: boolean;
}

/** Code with the line breaks inside brackets and after `\` taken out. */
function logicalLines(code: string): string[] {
  let depth = 0;
  let out = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
    if (c === '\\' && code[i + 1] === '\n') {
      out += ' ';
      i++;
    } else out += c === '\n' && depth > 0 ? ' ' : c;
  }
  return out.split(/[\n;]/);
}

/** `a.b as c` → `a.b`. */
const target = (part: string) => part.trim().split(/\s+/)[0];
/** `a.b as c` → `c`, and `a.b` → `a`. */
const localOf = (part: string) =>
  /\sas\s+(\w+)/.exec(part)?.[1] ?? target(part).split('.')[0];

/** The import statements of a file, also after `try:` or `if …:`. */
export function pythonImports({ code }: Pick<Lexed, 'code'>): Imported[] {
  return logicalLines(code.replaceAll('\r\n', '\n')).flatMap(
    (line): Imported[] => {
      const text = line.replace(/\s+/g, ' ').trim();
      const at = /(?:^|:) ?(?:import|from)[ .]/.exec(text);
      if (!at) return [];
      const statement = text.slice(at.index).replace(/^:?\s*/, '');
      const list = (text: string) =>
        text
          .replace(/[()]/g, ' ')
          .split(',')
          .filter((part) => target(part) !== '');
      if (statement.startsWith('import'))
        return list(statement.slice('import'.length)).map((part) => ({
          dots: 0,
          module: target(part).split('.'),
          names: [],
          locals: [localOf(part)],
        }));
      const split = statement.search(/\bimport\b/);
      const source = statement.slice('from'.length, split).trim();
      const m = split < 0 ? null : /^([. ]*)([\w.]*)$/.exec(source);
      if (!m) return [];
      const parts = list(statement.slice(split + 'import'.length));
      return [
        {
          dots: m[1].replace(/\s/g, '').length,
          module: m[2] ? m[2].split('.') : [],
          names: parts.map(target),
          locals: parts.map(localOf),
        },
      ];
    }
  );
}

/** Code that loads a module by a name the lexer cannot follow. */
const DYNAMIC =
  /\b(?:import_module|__import__|run_path|run_module|spec_from_file_location|SourceFileLoader|iter_modules|walk_packages|entry_points)\b/;

/** Django names the files with its addresses in a text: `include("chat.urls")`,
 * and the first one in its settings. */
const NAMES_URLS =
  /\b(?:(ROOT_URLCONF)\s{0,9}=|include\s{0,9}\()\s{0,9}\(?\s{0,9}["']$/;
/** A test that asks for an address of Django: with the client that it imports,
 * or with the one that pytest-django gives. */
const ASKS_DJANGO =
  /\b(?:django|rest_framework)\.test\b|\b(?:def\s{1,9}test|fixture\b[^\n]{0,200}\n\s{0,99}(?:async\s{1,9})?def\s)\w{0,200}\s{0,9}\([^)]{0,500}\b(?:admin_|async_)?client\b/;

/** More files with settings no person wrote. */
const MAX_SETTINGS = 20;

/** Longest dotted name looked up. */
const MAX_DEPTH = 20;

export interface PythonGraph {
  graph: Map<string, string[]>;
  /** Files with an import that could lead somewhere it was not followed to. */
  unresolved: Set<string>;
  /** What the imports of each file name. */
  bound: Map<string, Bound[]>;
  /** The first files with addresses of Django, for each test that may ask for
   * one. */
  urls: Map<string, string[]>;
  /** The file a dotted name (`svc.app.client`) leads to, longest first. */
  fileOf: (dotted: string) => string | null;
  /** Whether a module that starts with this name may be in the repository. */
  isHere: (name: string) => boolean;
  /** The `__init__.py` files that run before a module does. */
  packagesAbove: (file: string) => string[];
}

export function pythonGraph({
  files,
  unread = [],
  projects,
  names = new Set(),
}: {
  files: readonly PythonFile[];
  /** Python files that are there but were not read. */
  unread?: readonly string[];
  /** Folders with a `pyproject.toml` or `setup.py`. */
  projects: readonly string[];
  /** The names the projects here give their own package. */
  names?: ReadonlySet<string>;
}): PythonGraph {
  const all = new Set([...files.map((f) => f.file), ...unread]);
  const roots = [...new Set(['', ...projects])].flatMap((d) => [
    d,
    path.posix.join(d, 'src'),
  ]);
  /** Every folder and module name in the repository. */
  const local = new Set(
    [...all].flatMap((f) => f.replace(/\.py$/, '').split('/'))
  );
  const isHere = (name: string) => local.has(name) || names.has(name);
  const under = (dir: string, parts: readonly string[]) => {
    const base = path.posix.join(dir, ...parts);
    return [`${base}.py`, path.posix.join(base, '__init__.py')].filter((f) =>
      all.has(f)
    );
  };
  const places = (parts: readonly string[]) => [
    ...new Set(roots.flatMap((r) => under(r, parts))),
  ];
  const packagesAbove = (file: string) => {
    const out: string[] = [];
    for (
      let d = path.posix.dirname(file);
      all.has(path.posix.join(d, '__init__.py'));
      d = path.posix.dirname(d)
    ) {
      out.push(path.posix.join(d, '__init__.py'));
      if (d === '.') break;
    }
    return out;
  };
  const graph = new Map<string, string[]>();
  const unresolved = new Set<string>(unread);
  const bound = new Map<string, Bound[]>();
  const urls = new Map<string, string[]>();
  const settings = new Map<string, string[]>();
  for (const { file, lexed } of files) {
    const to = new Set<string>();
    const given: Bound[] = [];
    bound.set(file, given);
    const add = (found: readonly string[]) => {
      if (found.length > 1) unresolved.add(file);
      else
        for (const f of found)
          for (const g of [f, ...packagesAbove(f)]) to.add(g);
      return found.length > 0;
    };
    if (DYNAMIC.test(lexed.code)) unresolved.add(file);
    for (const { dots, module, names: own, locals } of pythonImports(lexed)) {
      let find = places;
      if (dots > 0) {
        const up = Array.from({ length: dots - 1 }, () => '..');
        const dir = path.posix.join(path.posix.dirname(file), ...up);
        find = (parts) => (dir.startsWith('..') ? [] : under(dir, parts));
      }
      const found = add(find(module));
      // `from a import b`: `b` is a module of the package `a`, or a name in it.
      const modules = own.filter((n) => add(find([...module, n])));
      const isLocal = dots > 0 || isHere(module[0]);
      if (!found && isLocal && (!own.length || modules.length < own.length))
        unresolved.add(file);
      const homes = find(module);
      for (const [i, name] of locals.entries()) {
        const itself = own.length > 0 ? find([...module, own[i]]) : homes;
        const from = [
          ...itself.map((f) => ({ file: f, name: null })),
          ...(own.length > 0 ? homes : []).map((f) => ({
            file: f,
            name: own[i],
          })),
        ];
        given.push({
          local: name,
          to: from,
          isLost: isLocal && from.length === 0,
        });
      }
    }
    for (const { text, at } of lexed.strings) {
      const names = NAMES_URLS.exec(lexed.code.slice(Math.max(0, at - 60), at));
      const found = names ? places(text.split('.', MAX_DEPTH)) : [];
      if (add(found) && names![1]) settings.set(file, found);
    }
    if (ASKS_DJANGO.test(lexed.code)) urls.set(file, []);
    to.delete(file);
    graph.set(file, [...to].sort());
  }
  // The settings are loaded before such a test, and they name the rest.
  for (const [file, own] of settings.size > 0 ? urls : [])
    for (const [from, found] of [...settings].slice(0, MAX_SETTINGS)) {
      own.push(...found);
      graph.set(file, [...new Set([...graph.get(file)!, from])].sort());
    }
  const fileOf = (dotted: string) => {
    const parts = dotted.split('.', MAX_DEPTH);
    for (let n = parts.length; n > 0; n--) {
      const [found] = places(parts.slice(0, n));
      if (found) return found;
    }
    return null;
  };
  return { graph, unresolved, bound, urls, fileOf, isHere, packagesAbove };
}
