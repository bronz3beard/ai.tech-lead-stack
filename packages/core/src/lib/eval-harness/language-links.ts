/**
 * Which file uses which, in the languages that are not parsed: what each file
 * declares and the package it is in. Read from the lexer's output, so comments
 * and strings do not count. Pure.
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
}
interface Rule {
  /** The file that names the project, where imports start with that name. */
  manifest?: string;
  read: (q: { file: string; lexed: Lexed; project: Source | null }) => Read;
}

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
      ? /^(?:\t| {1,8})(\w[\w, \t]*)/.exec(line)
      : /^(?:func|type|var|const)[ \t]+(\w[\w, \t]*)/.exec(line);
    for (const part of list?.[1].split(',') ?? [])
      names.push(part.trim().split(/\s/, 1)[0]);
  }
  // No other file can use these.
  return names.filter((n) => !['', '_', 'init', 'main'].includes(n));
}

const RULES: Readonly<Record<string, Rule>> = {
  go: {
    manifest: 'go.mod',
    read: ({ file, lexed: { code }, project }) => ({
      names: goNames(code),
      home:
        goHome(file, project) +
        (/^package[ \t]+\w+_test\b/m.test(code) ? '_test' : ''),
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
    const { names, home } = rule.read({ file: f.file, lexed, project });
    return [
      { file: f.file, language, lexed, names: [...new Set(names)], home },
    ];
  });
}
