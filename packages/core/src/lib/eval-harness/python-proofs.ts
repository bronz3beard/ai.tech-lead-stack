/**
 * Which AI code a Python test file proves nothing about: no test in it surely
 * runs, or its tests put something else in the place of that code. Pure.
 */
import path from 'node:path';

import { reachedFrom, usersOf } from './import-graph';
import type { Lexed } from './lex';
import { type Block, blocksOf, stringsIn } from './python-blocks';
import type { Bound, PythonGraph } from './python-imports';
import {
  allLeftOut,
  isIgnoredBy,
  isLeftOut,
  leftOutBySettings,
  marksIn,
  mayLeaveOut,
  readHook,
} from './python-left-out';
import { ANYTHING, mocksIn } from './python-mocks';
import {
  nameIn,
  type PythonNames,
  pythonNames,
  TOP,
  WHOLE,
} from './python-names';
import { isEvalFile, isTestPath } from './walk';

/** An AI call: its file and 1-based line. */
export interface Call {
  file: string;
  line: number;
}

/** `@unittest.skipIf(…)`, `pytest.skip(…)`, `pytest.mark.xfail`, a mark with no
 * name to read, …; not a parameter `skip=0`. */
const MAY_SKIP =
  /\bskip(?:if|If|Unless|Test)?\s{0,9}\(|\bSkipTest\b|\bimportorskip\b|\bxfail\b|\bexpectedFailure\b|\bmark\s{0,9}\.\s{0,9}skip|\bpytest\s{0,9}\.\s{0,9}mark\b(?!\s{0,9}\.)|^\s*@[\w.]{0,200}skip|\bpytest_ignore_collect\b/i;
/** `from unittest import skip as later` */
const RENAMES_SKIP =
  /\b(?:skip\w{0,20}|expectedFailure|xfail|importorskip)[ \t]{1,9}as\b/i;
/** Without a condition. An eval may ask for a key first, as a person starts it. */
const IS_OFF = /\b(?:mark|unittest)\s{0,9}\.\s{0,9}skip\b|^\s*@skip\b/;
/** A class or a file that says it holds no tests. */
const NO_TEST = /^\s*__test__\b/;
/** What runs a test that is `async`. */
const ASYNC = /asyncio|anyio|trio/i;
/** Runs before the tests of its file, or of the folder of a `conftest.py`. */
const FOR_ALL = /^(?:pytest_\w+|set_?[uU]p_?(?:[mM]odule|function)?)$/;

/** `import pytest`, `from unittest.mock import patch`: help for tests. */
const FOR_TESTS = /^[ \t]*(?:from|import)[ \t]+(?:pytest|unittest|mock)\b/m;

const isTestFile = (file: string) =>
  isTestPath(file) ||
  isEvalFile(file) ||
  path.posix.basename(file) === 'conftest.py';
const fileOf = (node: string) =>
  node.slice(0, Math.max(0, node.lastIndexOf('#')));

const has = (block: Block, pattern: RegExp) =>
  block.lines.some((l) => pattern.test(l.text));
/** Whether pytest or `unittest` takes the tests in a block. */
function isCollected(block: Block, made: ReadonlySet<Block | null>): boolean {
  if (block.kind !== 'class' || !block.parent) return block.kind === 'file';
  const isTestClass =
    has(block, /^\s*class\b[^:]*TestCase\b/) ||
    (/^Test/.test(block.name) && !made.has(block));
  return isTestClass && block.isPlain && isCollected(block.parent, made);
}
/** The classes around a block. */
const classesOf = ({ parent }: Block): Block[] =>
  parent?.kind === 'class' ? [parent, ...classesOf(parent)] : [];
/** The tests that a runner finds in a file. */
function testsIn(blocks: readonly Block[]): Block[] {
  // pytest takes no class that has one.
  const made = new Set(
    blocks.filter((b) => b.name === '__init__').map((b) => b.parent)
  );
  const tests = blocks.filter(
    (b) =>
      b.kind === 'def' &&
      /^test/.test(b.name) &&
      b.isPlain &&
      isCollected(b.parent!, made) &&
      !has(b, /^\s*@[^(]*\bfixture\b/)
  );
  const nameOf = (t: Block) => [t, ...classesOf(t)].map((b) => b.name).join();
  // One with the name of another takes its place.
  return [...new Map(tests.map((t) => [nameOf(t), t])).values()];
}
/** Whether it runs before each test of its file, or below its folder. */
const isForAll = (b: Block) =>
  b.kind === 'def' &&
  b.parent?.kind === 'file' &&
  (FOR_ALL.test(b.name) || has(b, /^\s*@[\s\S]*\bautouse\b/));

/** The result for each key, worked out once. */
function oncePerKey<V>(compute: (key: string) => V) {
  const done = new Map<string, V>();
  return (key: string): V => {
    if (!done.has(key)) done.set(key, compute(key));
    return done.get(key)!;
  };
}

interface ReadFile {
  lexed: Lexed;
  blocks: readonly Block[];
  bound: readonly Bound[];
}
/** What leads to the AI calls of each file: surely, and by the name of a method
 * alone. */
function leadsOf({
  names,
  read,
  calls,
}: {
  names: PythonNames;
  read: ReadonlyMap<string, ReadFile>;
  calls: readonly Call[];
}): Map<string, { sure: Set<string>; maybe: Set<string> }> {
  const from = new Map<string, string[]>();
  for (const file of new Set(calls.map((c) => c.file))) {
    const own = read.get(file);
    /** The block of each line. */
    const holds = new Map<number, string>();
    for (const block of own?.blocks ?? [])
      for (const { at, text } of block.lines) {
        const last = own!.lexed.lineAt(at + text.length);
        for (let n = own!.lexed.lineAt(at); n <= last; n++)
          holds.set(n, block.name);
      }
    const lines = calls.filter((c) => c.file === file).map((c) => c.line);
    from.set(
      file,
      lines.map((n) => nameIn(file, holds.get(n) ?? WHOLE))
    );
  }
  const [sure, maybe] = [usersOf(names.sure), usersOf(names.maybe)];
  return new Map(
    [...from].map(([file, nodes]) => [
      file,
      {
        sure: reachedFrom({ graph: sure, from: nodes }),
        maybe: reachedFrom({ graph: maybe, from: nodes }),
      },
    ])
  );
}

/** For each test file or eval: the files with AI calls that it leads to, but
 * proves nothing about. */
export function pythonProofs({
  files,
  imports,
  calls,
  conftestsOf,
  settings,
}: {
  files: readonly { file: string; lexed: Lexed }[];
  imports: Pick<PythonGraph, 'graph' | 'bound' | 'fileOf' | 'isHere'>;
  calls: readonly Call[];
  /** Each `conftest.py` that pytest loads for a file. */
  conftestsOf: (file: string) => readonly string[];
  /** `pyproject.toml`, `pytest.ini`, … */
  settings: readonly string[];
}): (file: string, isEval?: boolean) => Set<string> {
  const aiFiles = new Set(calls.map((c) => c.file));
  if (aiFiles.size === 0) return () => new Set();
  const read = new Map<string, ReadFile>(
    files.map(({ file, lexed }) => [
      file,
      { lexed, blocks: blocksOf(lexed), bound: imports.bound.get(file) ?? [] },
    ])
  );
  const isTestSide = oncePerKey(
    (file) =>
      isTestFile(file) || FOR_TESTS.test(read.get(file)?.lexed.code ?? '')
  );
  /** The files whose fixtures a file can use without their names: each
   * `conftest.py`, and what one of them takes over. */
  const loadedFor = oncePerKey((file) => {
    const seen = new Set([file, ...conftestsOf(file)]);
    for (const f of seen) {
      const own = read.get(f);
      for (const { local, to } of own?.bound ?? [])
        if (local === '*') for (const t of to) seen.add(t.file);
      for (const line of own?.blocks[0].lines ?? [])
        if (/^\s*pytest_plugins\b/.test(line.text))
          for (const { text } of stringsIn(own!.lexed, line)) {
            const plugin = imports.fileOf(text);
            if (plugin) seen.add(plugin);
          }
    }
    seen.delete(file);
    return [...seen];
  });
  const names = pythonNames({ files: read, isTest: isTestFile, loadedFor });
  const leads = leadsOf({ names, read, calls });
  const mocksOf = oncePerKey((file) =>
    mocksIn({
      ...imports,
      file: { file, ...read.get(file)! },
      exists: (n) => names.lines.has(n),
    })
  );
  const replacedAt = oncePerKey((node) =>
    linesAt(node).flatMap(mocksOf(fileOf(node)))
  );
  const linesAt = (node: string) => names.lines.get(node) ?? [];
  const isLineAt = (node: string, pattern: RegExp) =>
    linesAt(node).some((l) => pattern.test(l.text));

  const inTests = [...names.lines.keys()].filter((n) => isTestSide(fileOf(n)));
  const isInTests = new Set(inTests);
  const users = usersOf(
    inTests.map((n) => [n, names.maybe.get(n)!.filter((t) => isInTests.has(t))])
  );
  /** The names in the files for tests that do so themselves, or run or load
   * another one there that does. */
  const leadingTo = (does: (node: string) => boolean) =>
    reachedFrom({ graph: users, from: inTests.filter(does) });
  const skipping = leadingTo((n) => isLineAt(n, MAY_SKIP));
  const noTests = leadingTo((n) => isLineAt(n, NO_TEST));
  const dropping = leadingTo((n) =>
    linesAt(n).some((l) => mayLeaveOut(l, MAY_SKIP))
  );
  const replacing = oncePerKey((to) =>
    leadingTo((n) =>
      replacedAt(n).some((r) => r === ANYTHING || leads.get(to)!.maybe.has(r))
    )
  );

  /** What runs for each test of a file, or below a `conftest.py`. */
  const forAllIn = oncePerKey((file) =>
    (read.get(file)?.blocks ?? [])
      .filter(isForAll)
      .map((block) => ({ from: file, block }))
  );
  const hooksOf = oncePerKey((file) => {
    // One that the file imports counts as its own.
    const given = (read.get(file)?.bound ?? []).flatMap(({ to }) =>
      to.flatMap((t) => forAllIn(t.file).filter((x) => x.block.name === t.name))
    );
    return [...forAllIn(file), ...given].map(({ from, block }) => {
      const node = nameIn(from, block.name);
      const { by, gives } = readHook({
        block,
        lexed: read.get(from)!.lexed,
        constants: () =>
          [...reachedFrom({ graph: names.sure, from: [node] })].flatMap((n) =>
            n === node
              ? []
              : linesAt(n).flatMap((line) =>
                  stringsIn(read.get(fileOf(n))!.lexed, line).map((x) => x.text)
                )
          ),
        maySkip: MAY_SKIP,
      });
      const isOpen = names.maybe.get(node)!.some((n) => dropping.has(n));
      return { node, by: isOpen ? null : by, gives };
    });
  });
  const bySettings = leftOutBySettings(settings);
  /** The names that have or give a mark by which tests are left out. */
  const markedBy = oncePerKey((marks) => {
    const by = new Set(marks.split(' ').filter(Boolean));
    return leadingTo((n) => isLeftOut(by, marksIn(linesAt(n))));
  });
  /** What happens before each test of a file. */
  const readFile = (file: string) => {
    const above = loadedFor(file).filter(isTestSide);
    const hooks = [file, ...above].flatMap(hooksOf);
    const by = allLeftOut([bySettings, ...hooks.map((h) => h.by)]);
    const marked = markedBy([...(by ?? [])].sort().join(' '));
    const tops = [file, ...above].map((f) => nameIn(f, TOP));
    const hasAsync =
      settings.some((text) => ASYNC.test(text)) ||
      [file, ...above].some((f) => ASYNC.test(read.get(f)!.lexed.code));
    return {
      hasAsync,
      marked,
      isOut:
        isLeftOut(
          by,
          hooks.flatMap((h) => h.gives)
        ) ||
        tops.some((n) => skipping.has(n) || marked.has(n)) ||
        isLineAt(tops[0], NO_TEST) ||
        [file, ...above].some((f) =>
          RENAMES_SKIP.test(read.get(f)!.lexed.code)
        ) ||
        above.some((f) =>
          linesAt(nameIn(f, TOP)).some((line) =>
            isIgnoredBy({ line, lexed: read.get(f)!.lexed, file })
          )
        ),
      isOff: isLineAt(tops[0], IS_OFF),
      nodes: [...tops, ...hooks.map((h) => h.node)],
    };
  };
  return (file, isEval = false) => {
    const own = read.get(file);
    const reached = reachedFrom({ graph: imports.graph, from: [file] });
    const targets = [...aiFiles].filter((f) => f !== file && reached.has(f));
    if (!own || targets.length === 0) return new Set();
    const around = readFile(file);
    if (isEval ? around.isOff : around.isOut) return new Set(targets);
    const tests = testsIn(own.blocks);
    // A script is one eval as a whole.
    const all = (
      isEval && tests.length === 0
        ? [own.blocks]
        : tests.map((t) => [t, ...classesOf(t)])
    ).map((blocks) => {
      const nodes = blocks.map((b) => nameIn(file, b.name));
      const isOut = isEval
        ? nodes.some((n) => isLineAt(n, IS_OFF))
        : nodes.some((n) => skipping.has(n) || around.marked.has(n)) ||
          // A class takes it over from the class that it extends.
          nodes.slice(1).some((n) => noTests.has(n)) ||
          (!around.hasAsync && has(blocks[0], /^\s*async\b/));
      return { nodes, isOut };
    });
    return new Set(
      targets.filter((to) => {
        const isReplaced = (nodes: readonly string[]) =>
          nodes.some((n) => replacing(to).has(n));
        if (isReplaced(around.nodes)) return true;
        const clean = all.filter((t) => !t.isOut && !isReplaced(t.nodes));
        // Where only some of the tests count, one of them has to name the code.
        const isProven =
          clean.length > 0 &&
          (clean.length === all.length ||
            clean.some((t) => t.nodes.some((n) => leads.get(to)!.sure.has(n))));
        return !isProven;
      })
    );
  };
}
