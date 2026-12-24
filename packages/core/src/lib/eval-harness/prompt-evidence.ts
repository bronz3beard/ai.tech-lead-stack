/**
 * Whether code in a language read by SDK rules may check a prompt where the
 * script does not look. Evidence only ever makes a missing check unknown:
 * naming a folder does not prove a check. Pure.
 */
import path from 'node:path';

import { LANGUAGES } from '../stack/stack';
import { lex } from './lex';

const RULES_EXTENSIONS = new Set(
  LANGUAGES.filter((l) => l.coverage === 'rules').flatMap((l) => l.extensions)
);
/** A file in a language read by SDK rules (`ai-rules.ts`). */
export const hasRules = (file: string) =>
  RULES_EXTENSIONS.has(path.posix.extname(file).toLowerCase());

/** Code that lists files, so it can reach a prompt without naming it. */
const LISTS_FILES = new RegExp(
  [
    '\\b(?:i?glob|rglob|iterdir|listdir|scandir)\\s{0,9}\\(',
    '\\.(?:glob|each_child|listfiles)\\b',
    // A bare `walk(` is any recursive function, unless it was imported.
    '(?<!\\b(?:ast|self|this))\\.f?walk\\s{0,9}\\(',
    '\\bimport\\s{1,9}[^\\n]{0,200}\\bf?walk\\b',
    '\\bimport\\s{0,9}\\([^)]{0,500}\\bf?walk\\b',
    '\\bwalk(?:dir|filetree|topdown|bottomup)\\s{0,9}\\(',
    '\\bwalk(?:dir|builder)::new\\b',
    '\\b(?:read_?dir|readdirnames|list_?files|all_?files|alldirectories)\\s{0,9}\\(',
    '\\b(?:get_?|enumerate)(?:files|directories|filesystem(?:entries|infos))\\s{0,9}\\(',
    '\\b(?:newdirectorystream|filepathglob)\\s{0,9}\\(',
    '\\bgetresources\\(\\s{0,9}["\']',
    '\\bfiles\\s{0,40}\\.(?:list|find)\\s{0,9}\\(',
    '\\bfile::(?:files|directories)\\s{0,9}\\(',
    '(?<!\\$)\\bdir(?:\\[|\\.(?:glob|children|each_child|entries|foreach)\\b)',
    '\\bfind\\.find\\b|(?:directory|filesystem|glob)iterator\\b',
    '\\bfinder::create\\b|\\bnew\\s{1,9}finder\\b',
  ].join('|'),
  'i'
);
/** The patterns of `//go:embed`, a comment that puts files in the program. */
const GO_EMBED = /^[ \t]{0,99}\/\/go:embed[ \t]([^\n]{0,2000})/gm;
/** A pattern that takes in a folder or several files, not one named file. */
const EMBEDS_MANY = /\*|\ball:|(?:^|[\s/])[\w-]+\/?(?=\s|$)/;
/** What separates names in a path or a command line. */
const SEPARATORS = /[\s/\\=:,;"'`(){}<>|]+/;
/** Outside a string the lexer saw (a heredoc, a string over several lines or
 * inside another), only a path, a file name, a quoted word or a word of a Ruby
 * `%w[…]` counts: a plain word there is code. */
const PIECES = /[^\s"'`(){}<>|,;=[\]]+/g;
const QUOTED = /(?<=["'])[\w-]{1,200}(?=["'])/g;
const WORD_LIST = /%[wi][[({<]([^\])}>]{0,2000})/gi;

interface Text {
  file: string;
  text: string;
}

/** Tells whether a prompt's checks may be in one of these files: one names the
 * prompt's file or folder in a string, lists files, or was not read. */
export function mayCheckPrompt({
  texts,
  unread,
}: {
  texts: readonly Text[];
  /** Files left out by a size cap or an error. */
  unread: readonly string[];
}): (prompt: string) => boolean {
  if (unread.some(hasRules)) return () => true;
  const names = new Set<string>();
  for (const { file, text } of texts.filter((t) => hasRules(t.file))) {
    const { code, uncommented, strings } = lex({ file, text });
    const embeds = [...text.matchAll(GO_EMBED)].map((m) => m[1]);
    if (LISTS_FILES.test(code) || embeds.some((e) => EMBEDS_MANY.test(e)))
      return () => true;
    const parts = [
      ...embeds,
      ...strings.map((s) => s.text),
      ...(uncommented.match(PIECES) ?? []).filter(
        (p) => /[/\\.]/.test(p) && !p.includes('::')
      ),
      ...(uncommented.match(QUOTED) ?? []),
      ...[...uncommented.matchAll(WORD_LIST)].map((m) => m[1]),
    ];
    for (const part of parts)
      for (const name of part.split(SEPARATORS)) names.add(name);
  }
  if (names.has('ls-files')) return () => true;
  return (prompt) =>
    names.has(path.posix.basename(prompt)) ||
    names.has(path.posix.basename(path.posix.dirname(prompt)));
}
