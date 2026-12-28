/**
 * Which AI calls a Python test file proves something about: a test in it surely
 * runs and comes to the call, and puts nothing else in the place of its code.
 * Pure.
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
import { type ReadFile } from './python-parts';
import { settingsLeaveOut } from './python-settings';
import { type Call, pythonWays } from './python-ways';
import { isEvalFile, isTestPath } from './walk';

/** `@unittest.skipIf(…)`, `pytest.skip(…)`, `pytest.mark.xfail`, a mark with no
 * name to read, …; not a parameter `skip=0`. */
const MAY_SKIP =
  /\bskip(?:if|If|Unless|Test)?\s{0,9}\(|\bSkipTest\b|\bimportorskip\b|\bxfail\b|\bexpectedFailure\b|\bmark\s{0,9}\.\s{0,9}skip|\bpytest\s{0,9}\.\s{0,9}mark\b(?!\s{0,9}\.)|^\s*@[\w.]{0,200}skip|\bpytest_ignore_collect\b/i;
/** `from unittest import skip as later` */
const RENAMES_SKIP =
  /\b(?:skip\w{0,20}|expectedFailure|xfail|importorskip)[ \t]{1,9}as\b/i;
/** Without a condition. An eval may ask for a key first, as a person starts it. */
const IS_OFF = /\b(?:mark|unittest)\s{0,9}\.\s{0,9}skip\b|^\s*@skip\b/;
/** Leaves the test from inside: `pytest.skip("no key")`, not a mark. */
const SKIPS =
  /^(?!\s*@)(?![\s\S]*\bmark\b)[\s\S]*(?:\bskip(?:Test)?\s{0,9}\(|\bSkipTest\b|\bimportorskip\b)/;
/** A class or a file that says it holds no tests. */
const NO_TEST = /^\s*__test__\b/;
/** What runs a test that is `async`. */
const ASYNC = /asyncio|anyio|trio/i;
/** Runs before the tests of its file, or of the folder of a `conftest.py`. */
const FOR_ALL = /^(?:pytest_\w+|set_?[uU]p_?(?:[mM]odule|function)?)$/;

/** `import pytest`, `from unittest.mock import patch`: help for tests. */
const FOR_TESTS = /^[ \t]*(?:from|import)[ \t]+(?:pytest|unittest|mock)\b/m;

/** Where a call is, when its line is known. */
export type Place = Pick<Call, 'file'> & Partial<Call>;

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

/** The names that may lead to the AI calls of each file, also by the name of a
 * method alone. */
function leadsOf({
  names,
  read,
  calls,
}: {
  names: PythonNames;
  read: ReadonlyMap<string, ReadFile>;
  calls: readonly Call[];
}): Map<string, Set<string>> {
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
  const graph = usersOf(names.maybe);
  return new Map(
    [...from].map(([file, nodes]) => [
      file,
      reachedFrom({ graph, from: nodes }),
    ])
  );
}

/** For each test file or eval: whether it proves something about an AI call. */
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
  settings: Parameters<typeof settingsLeaveOut>[0];
}): (file: string, isEval?: boolean) => (call: Place) => boolean {
  const aiFiles = new Set(calls.map((c) => c.file));
  if (aiFiles.size === 0) return () => () => false;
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
  const leaving = leadingTo((n) => isLineAt(n, SKIPS));
  const noTests = leadingTo((n) => isLineAt(n, NO_TEST));
  const dropping = leadingTo((n) =>
    linesAt(n).some((l) => mayLeaveOut(l, MAY_SKIP))
  );
  const replacing = oncePerKey((to) =>
    leadingTo((n) =>
      replacedAt(n).some((r) => r === ANYTHING || leads.get(to)!.has(r))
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
      return { node, at: { file: from, block }, by: isOpen ? null : by, gives };
    });
  });
  const leftOutOf = settingsLeaveOut(settings);
  /** The names that have or give a mark by which tests are left out. */
  const markedBy = oncePerKey((marks) => {
    const by = new Set(marks.split(' ').filter(Boolean));
    return leadingTo((n) => isLeftOut(by, marksIn(linesAt(n))));
  });
  /** What happens before each test of a file. */
  const readFile = (file: string) => {
    const above = loadedFor(file).filter(isTestSide);
    const hooks = [file, ...above].flatMap(hooksOf);
    const { marks, isOut, isTestOut } = leftOutOf(file);
    const by = allLeftOut([marks, ...hooks.map((h) => h.by)]);
    const marked = markedBy([...(by ?? [])].sort().join(' '));
    const tops = [file, ...above].map((f) => nameIn(f, TOP));
    const hasAsync =
      settings.texts.some(({ text }) => ASYNC.test(text)) ||
      [file, ...above].some((f) => ASYNC.test(read.get(f)!.lexed.code));
    return {
      hasAsync,
      marked,
      isTestOut,
      isOut:
        isOut ||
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
      blocks: [
        ...[file, ...above].map((f) => ({
          file: f,
          block: read.get(f)!.blocks[0],
        })),
        ...hooks.map((h) => h.at),
      ],
    };
  };
  const ways = pythonWays({ files: read, loadedFor, isTestSide });
  const provenBy = (file: string, isEval: boolean): Set<Call> => {
    const own = read.get(file);
    const reached = reachedFrom({ graph: imports.graph, from: [file] });
    const around = own ? readFile(file) : null;
    if (!own || !around || (isEval ? around.isOff : around.isOut))
      return new Set();
    const isReplaced = (to: string, nodes: readonly string[]) =>
      nodes.some((n) => replacing(to).has(n));
    let open = calls.filter(
      ({ file: to }) =>
        to !== file && reached.has(to) && !isReplaced(to, around.nodes)
    );
    const tests = testsIn(own.blocks);
    // A script is one eval as a whole.
    const isScript = isEval && tests.length === 0;
    const proven = new Set<Call>();
    const comesFrom = ways({ file, before: around.blocks, mayFail: isEval });
    for (const blocks of isScript
      ? [own.blocks.slice(0, 1)]
      : tests.map((t) => [t, ...classesOf(t)])) {
      if (open.length === 0) break;
      const nodes = (isScript ? own.blocks : blocks).map((b) =>
        nameIn(file, b.name)
      );
      const isOut = isEval
        ? nodes.some((n) => isLineAt(n, IS_OFF) || leaving.has(n))
        : around.isTestOut(blocks.map((b) => b.name).reverse()) ||
          nodes.some((n) => skipping.has(n) || around.marked.has(n)) ||
          // A class takes it over from the class that it extends.
          nodes.slice(1).some((n) => noTests.has(n)) ||
          (!around.hasAsync && has(blocks[0], /^\s*async\b/));
      if (isOut) continue;
      const comesTo = comesFrom(blocks);
      const found = open.filter(
        (c) => comesTo(c) && !isReplaced(c.file, nodes)
      );
      for (const call of found) proven.add(call);
      open = open.filter((c) => !proven.has(c));
    }
    return proven;
  };
  const provenIn = oncePerKey((key) => {
    const isEval = key.startsWith('eval ');
    const proven = provenBy(key.slice(key.indexOf(' ') + 1), isEval);
    return new Set([...proven].map((c) => `${c.file}:${c.line}`));
  });
  return (file, isEval = false) =>
    ({ file: to, line }) =>
      provenIn(`${isEval ? 'eval' : 'test'} ${file}`).has(`${to}:${line}`);
}
