/**
 * Whether one test may stop the others of a run, also those in other files:
 * `fit "adds"` where RSpec runs only what has a tag, `focus` of Minitest and
 * `->only()` of Pest. Read with text patterns, so a doubt is a yes. Pure.
 */
import path from 'node:path';

import type { Unit } from './language-links';

/** RSpec runs only the tests with this tag, once there is one:
 * `filter_run_when_matching :focus`, `filter_run_including focus: true`. */
const FILTER =
  /\bfilter_run(?:_including|_when_matching)?\b[ \t(]{0,9}(?::(\w+)|(\w+):(?!:))?/g;
/** What `fit` and its like give to a test. */
const FOCUS = 'focus';
const FOCUSED =
  /^[ \t]*(?:RSpec\.)?(?:f(?:it|describe|context|specify|example|feature|scenario)|focus)\b(?![ \t]*[=.,])/m;
/** `it "adds", :focus do`, `it("adds", focus: true) {`: a test has a block, and
 * `Window.new("a", focus: true)` has none. */
const tagged = (tag: string) =>
  new RegExp(
    `,\\s{0,99}(?::${tag}\\b|${tag}:(?!:|\\s{0,9}(?:false|nil)\\b))(?:,\\s*\\n|[^\\n(){};]){0,300}\\)?[ \\t]*(?:\\bdo\\b|\\{)`
  );
/** No person writes more of them. */
const MAX_FILTERS = 9;
/** `require "ask"` in a test, `--require ask` in `.rspec`. */
const LOADS =
  /(?:^[ \t]*require(_relative)?[ \t(]*["']|--require[ =])([\w./-]+)/gm;

interface Text {
  file: string;
  text: string;
}
interface Run {
  language: string;
  /** What is there for the tests of the language. */
  tests: readonly Unit[];
  /** The files `.rspec`. */
  options: readonly Text[];
  /** Every file of the repository that is read. */
  files: ReadonlySet<string>;
  /** Whether a file of the language could not be read. */
  isUnread: boolean;
}
/** Whether the tests load something that is not in the repository: it may
 * hold a filter, or be what gives them `focus`. */
const loadsOther = ({ tests, options, files }: Run) =>
  [
    ...options,
    ...tests.map((u) => ({ file: u.file, text: u.lexed.uncommented })),
  ].some(({ file, text }) =>
    [...text.matchAll(LOADS)].some(([, isNear, name]) => {
      // The test tools look for a plain name in these folders.
      const dirs = isNear
        ? [path.posix.dirname(file)]
        : ['lib', 'spec', 'test', '.'];
      const own = `${name.replace(/\.rb$/, '')}.rb`;
      return !dirs.some((dir) => files.has(path.posix.join(dir, own)));
    })
  );

export function mayRunOne(run: Run): boolean {
  const { language, tests, isUnread } = run;
  if (language === 'php')
    return tests.some((u) => /->only\(\s*\)/.test(u.lexed.code));
  if (language !== 'ruby') return false;
  const marks = tests.map((u) => u.lexed.code);
  const has = (tag: string) =>
    marks.some(
      (code) => tagged(tag).test(code) || (tag === FOCUS && FOCUSED.test(code))
    );
  const filters = new Set(
    tests.flatMap((u) =>
      [...u.lexed.code.matchAll(FILTER)].map((m) => m[1] ?? m[2] ?? FOCUS)
    )
  );
  return (
    filters.size > MAX_FILTERS ||
    [...filters].some(has) ||
    (has(FOCUS) && (isUnread || loadsOther(run)))
  );
}
