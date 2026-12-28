import { commentMark } from '../../../lex';
import type { Files } from '../graph-of';

/** What the developer does after the paste: in `file`, `from` becomes `to`. */
export type Edit = readonly [file: string, from: string, to: string];

/** Takes the comment marks off `lines`, which have to stand there as they are. */
export const uncomment = (file: string, lines: readonly string[]): Edit[] =>
  lines.map((line) => [file, `${commentMark(file)} ${line}`, line]);

/** `lines` with `indent` before each one. */
export const indented = (indent: string, lines: readonly string[]) =>
  lines.map((line) => `${indent}${line}\n`).join('');

/** The test data of one language. `kits.test.ts` runs it, so a new language
 * needs a file like `python.ts` and no test code. */
export interface KitRows {
  /** Its name in the titles of the tests. */
  language: string;
  /** A file that needs every check: it calls a local model, reads the answer as
   * JSON and writes a file. */
  file: string;
  /** Its input is called `prompt` and its answer `text`, as in the recipes. A
   * comment line `BEFORE` and one `AFTER` say where code for the call goes, and
   * one `BESIDE` where a function goes that the call uses. */
  code: string;
  /** The rest of the repository, such as `go.mod`. */
  project?: Files;
  /** By check: the part only the developer can write. The second try repeats the
   * check of the answer, so it is pasted into the file that has that one. */
  written: Readonly<Record<string, readonly Edit[]>>;
  /** The packages its recipes need. A recipe names each one and the version it
   * was tried with: `pytest (tried with 9.2)`. Empty when the language brings
   * all that is needed. */
  packages: readonly string[];
  /** Files whose names are easy to get wrong. */
  names: readonly {
    file: string;
    /** Its text; without it the kit gets none. */
    code?: string;
    /** The line of its call; 1 when that says nothing. */
    line?: number;
    /** The project files above it, such as `go.mod`. */
    project?: Files;
    /** Where its test and its eval go; `<file>:1` when they are told in words. */
    test: string;
    eval: string;
    /** What the pasted code has to hold. */
    holds: readonly string[];
  }[];
}
