/**
 * Which Python tests the settings of pytest leave out: `addopts` with `-m`,
 * `-k`, `--ignore` or `--deselect`, and the folders and names that it takes
 * tests from. Pure.
 */
import path from 'node:path';

import { globFits } from './globs';

/** What the settings leave out of one test file. */
export interface BySettings {
  /** The marks of the tests that they leave out. */
  marks: ReadonlySet<string>;
  /** All tests of the file, or nobody can tell which. */
  isOut: boolean;
  /** One test, by the names of its classes and its own. */
  isTestOut: (names: readonly string[]) => boolean;
}

/** With more names than this nobody can tell in time what they leave out. */
const MAX_NAMES = 1_000;

/** `# addopts = -k a`, `"tests", # not tests/live` */
const COMMENT = /(?:^|[ \t])#[^\n]*|^[ \t]*;[^\n]*/gm;
/** `[tool.ruff]` or `markers =` on a line of its own ends a value. */
const NEXT = /\n[ \t]*(?:\[|\w[\w.-]*[ \t]*=)/g;

/** What stands behind each `key =`, in the form of TOML or of an INI file. */
function valuesOf(text: string, key: string): string[] {
  const values: string[] = [];
  let end = 0;
  for (const m of text.matchAll(new RegExp(`\\b${key}["']?[ \\t]*=`, 'g'))) {
    if (m.index < end) continue;
    NEXT.lastIndex = m.index + m[0].length;
    end = NEXT.exec(text)?.index ?? text.length;
    values.push(text.slice(m.index + m[0].length, end));
  }
  return values;
}
/** `a b`, `"a b"`, `["a", "b"]` */
const wordsOf = (value: string) =>
  value
    .trim()
    .replace(/^\[|\][^\]]*$/g, '')
    .match(/[^\s"',]+/g) ?? [];

/** `-m "not slow"`, `"-k", "not live"`, `--ignore=tests/live` */
const OPTION =
  /(?<![\w-])-(?:[vqslx]{0,9}([mk])|-(ignore-glob|ignore|deselect)(?![\w-]))(?:["']\s{0,99},)?[\s=]{0,99}(?:\\?["']([^"'\n]{0,9999})|([^\s"',\]]{1,9999}))?/g;

/** The words of `not a and not b` and of `not (a or b)`: a test with one of
 * them is left out. Null for any other question. */
function leftOutBy(question: string): string[] | null {
  const plain = question.replace(/\\$/, '').trim().replace(/\s+/g, ' ');
  if (plain === '') return [];
  return /^not [^\s()]+(?: and not [^\s()]+)*$/.test(plain) ||
    /^not ?\( ?[^\s()]+(?: or [^\s()]+)* ?\)$/.test(plain)
    ? plain.split(/[\s()]+/).filter((w) => !/^(?:not|and|or)?$/.test(w))
    : null;
}

/** Whether `tests/live`, `*_live.py` or `live*` may be a file or a folder
 * above it. The folder in which pytest starts is not known, and its `*` stands
 * for more than one folder too. */
function mayBe(pattern: string, file: string): boolean {
  if (/[?[]/.test(pattern)) return true;
  const own = `/${file}/`;
  let at = 0;
  for (const part of `/${pattern.replace(/^(?:\.?\/)+|\/+$/g, '')}/`.split(
    '*'
  )) {
    const found = own.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return true;
}
/** Whether a path of `testpaths` is a file or a folder above it. */
const isAbove = (folder: string, file: string) =>
  folder === '.' ||
  [folder, `${folder}/**`].some((p) => globFits(p, file) === true);

/** What one settings file says. */
function readSettings({ file, text }: { file: string; text: string }) {
  const plain = text.replace(COMMENT, '');
  const listOf = (key: string) => valuesOf(plain, key).flatMap(wordsOf);
  const found = {
    folder: path.posix.dirname(file),
    /** A question whose answer is not known. */
    isOpen: false,
    marks: [] as string[],
    words: [] as string[],
    ignored: listOf('norecursedirs'),
    deselected: [] as string[],
    folders: listOf('testpaths').map((p) =>
      path.posix.join(path.posix.dirname(file), p).replace(/\/+$/, '')
    ),
    names: listOf('python_files'),
  };
  for (const value of valuesOf(plain, 'addopts'))
    for (const [, short, long, quoted, bare] of value.matchAll(OPTION)) {
      const given = quoted ?? bare;
      const asked = short && given !== undefined ? leftOutBy(given) : [];
      if (given === undefined || asked === null) found.isOpen = true;
      else if (long === 'deselect')
        // `test_a.py::test_b[1]` leaves out one of its values.
        found.deselected.push(given.replace(/^(?:\.?\/)+|\[.*$/g, ''));
      else if (long) found.ignored.push(given);
      else {
        found.marks.push(...asked);
        if (short === 'k')
          found.words.push(...asked.map((w) => w.toLowerCase()));
      }
    }
  const { marks, words, ignored, deselected, folders, names } = found;
  const lists = [marks, words, ignored, deselected, folders, names];
  if (lists.some((list) => list.length > MAX_NAMES)) {
    found.isOpen = true;
    for (const list of lists) list.length = 0;
  }
  return found;
}

/** For each test file: what the settings in its folder and above leave out. */
export function settingsLeaveOut({
  texts,
  unread,
}: {
  /** `pyproject.toml`, `pytest.ini`, … */
  texts: readonly { file: string; text: string }[];
  unread: readonly string[];
}): (file: string) => BySettings {
  const all = texts.map(readSettings);
  const isBelow = (file: string, folder: string) =>
    folder === '.' || file.startsWith(`${folder}/`);
  return (file) => {
    const own = all.filter((s) => isBelow(file, s.folder));
    const name = path.posix.basename(file);
    const words = own.flatMap((s) => s.words);
    const deselected = own.flatMap((s) => s.deselected);
    return {
      marks: new Set(own.flatMap((s) => s.marks)),
      isOut:
        unread.some((s) => isBelow(file, path.posix.dirname(s))) ||
        own.some(
          (s) =>
            s.isOpen ||
            s.ignored.some((p) => mayBe(p, file)) ||
            (s.folders.length > 0 &&
              !s.folders.some((p) => isAbove(p, file))) ||
            (s.names.length > 0 &&
              !s.names.some((p) => globFits(p, name) === true))
        ),
      isTestOut: (names) => {
        const id = `/${file}::${names.join('::')}`;
        const lower = id.toLowerCase();
        return (
          words.some((w) => lower.includes(w)) ||
          deselected.some((d) => id.includes(`/${d}`))
        );
      },
    };
  };
}
