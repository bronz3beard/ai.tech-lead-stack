/**
 * Which file uses which, in the languages that are not parsed: what each file
 * declares. Read from the lexer's output, so comments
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
}
export interface Unit extends Read {
  file: string;
  language: string;
  lexed: Lexed;
}
interface Rule {
  read: (lexed: Lexed) => Read;
}

export const languageOf = (file: string): string | undefined =>
  LANGUAGES.find((l) =>
    l.extensions.includes(path.posix.extname(file).toLowerCase())
  )?.id;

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
  go: { read: ({ code }) => ({ names: goNames(code) }) },
};

/** The files of the languages above. */
export function unitsOf(files: readonly Source[]): Unit[] {
  return files.flatMap((f) => {
    const language = languageOf(f.file) ?? '';
    const rule = RULES[language];
    if (!rule) return [];
    const lexed = lex(f);
    const { names } = rule.read(lexed);
    return [{ file: f.file, language, lexed, names: [...new Set(names)] }];
  });
}
