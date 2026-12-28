import type { Files } from '../graph-of';

/** What the developer does after the paste: in `file`, `from` becomes `to`. */
export type Edit = readonly [file: string, from: string, to: string];

/** The test data of one language. `kits.test.ts` runs it, so a new language
 * needs a file like `python.ts` and no test code. */
export interface KitRows {
  /** Its id in `stack.ts`. */
  language: string;
  /** A file that needs every check: it calls a local model and writes a file. */
  file: string;
  code: string;
  /** By check: the part only the developer can write. */
  written: Readonly<Record<string, readonly Edit[]>>;
  /** Files whose names are easy to get wrong. */
  names: readonly {
    file: string;
    /** The project files above it, such as `go.mod`. */
    project?: Files;
    /** Where its test and its eval go. */
    test: string;
    eval: string;
    /** What the pasted code has to hold. */
    holds: readonly string[];
  }[];
}
