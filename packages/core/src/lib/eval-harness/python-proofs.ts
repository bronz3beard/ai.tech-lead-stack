/**
 * Which AI calls a Python test file proves something about: a test in it surely
 * runs and comes to the call, and puts nothing else in the place of its code.
 * Pure.
 */
import path from 'node:path';

import { reachedFrom, usersOf } from './import-graph';
import type { Lexed } from './lex';
import {
  type Block,
  blocksOf,
  classesOf,
  has,
  type Line,
  stringsIn,
  testsIn,
} from './python-blocks';
import type { PythonGraph } from './python-imports';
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
import { isOpenLine } from './python-open';
import { type ReadFile } from './python-parts';
import { settingsLeaveOut, type TestRun } from './python-settings';
import { type Mode, withoutTypes } from './python-uses';
import { type Call, pythonWays } from './python-ways';
import type { Judged } from './python-weak';
import { isEvalFile, isTestPath, STAND_IN_NAME } from './walk';

/** `@unittest.skipIf(…)`, `pytest.skip(…)`, `pytest.mark.xfail`, a mark with no
 * name to read, …; not a parameter `skip=0`. */
const MAY_SKIP =
  /\bskip(?:if|If|Unless|Test)?\s{0,9}\(|\bskip\s{0,9}\.\s{0,9}Exception\b|\braise\s{1,9}[\w.]{0,200}Skipped\b|\bpytest\s{0,9}\.\s{0,9}exit\s{0,9}\(|\bSkipTest\b|\bimportorskip\b|\bxfail\b|\bexpectedFailure\b|\bmark\s{0,9}\.\s{0,9}skip|\bpytest\s{0,9}\.\s{0,9}mark\b(?!\s{0,9}\.)|^\s*@[\w.]{0,200}skip|\bpytest_ignore_collect\b/i;
/** `from unittest import skip as later` */
const RENAMES_SKIP =
  /\b(?:skip\w{0,20}|expectedFailure|xfail|importorskip)[ \t]{1,9}as\b/i;
/** Without a condition. An eval may ask for a key first, as a person starts it. */
const IS_OFF = /\b(?:mark|unittest)\s{0,9}\.\s{0,9}skip\b|^\s*@skip\b/;
/** Leaves the test from inside: `pytest.skip("no key")`, not a mark. */
const SKIPS =
  /^(?!\s*@)(?![\s\S]*\bmark\b)[\s\S]*(?:\bskip(?:Test)?\s{0,9}(?:\(|\.\s{0,9}Exception\b)|\bSkipTest\b|\bimportorskip\b)/;
/** What a kit calls something that may leave a test out: `@requires_openai`,
 * `needs_key()`. Its code is not here to read. */
const ASKS_FOR =
  /^(?:(?:[Ss]kip|[Rr]equire|[Nn]eed|[Oo]nly|[Uu]nless)s?(?:_\w+|[A-Z]\w*)?|slow|depends)$/;
const MAY_ASK = /skip|require|need|only|unless|slow|depends/i;
const DEF = /^\s*(?:async\s+)?def\s/;
/** A class or a file that says it holds no tests. */
const NO_TEST = /^\s*__test__\b/;
/** Gives a recorded answer, or one from a server of the test. */
const REPLAYS =
  /\b(?:vcr\w*|\w*cassettes?|betamax|responses\s*\.\s*(?:activate|add\w*)|respx|aioresponses|httpretty|pook|httpserver|make_httpserver|\w*HTTPServer|HttpMocker)\b/;
/** What runs a test that is `async`. */
const ASYNC = /asyncio|anyio|trio|\bdjango\.test\b/i;
/** Runs before the tests of its file, or of the folder of a `conftest.py`. */
const FOR_ALL = /^(?:pytest_\w+|set_?[uU]p_?(?:[mM]odule|function)?)$/;

/** `import pytest`, `from unittest.mock import patch`: help for tests. */
const FOR_TESTS = /^[ \t]*(?:from|import)[ \t]+(?:pytest|unittest|mock)\b/m;

const FIXTURE = /^\s*@[^(]*\bfixture\b/;
const FIXTURES = /\b(?:usefixtures|getfixturevalue)\b/;
/** `kit.requires_openai` */
const CHAIN = /(?<![.\w])[A-Za-z_]\w*(?:\s{0,9}\.\s{0,9}\w+){0,20}/g;
/** `client.responses.create(` */
const CALLED = /\b\w+(?:\s{0,9}\.\s{0,9}\w+){0,20}(?=\s{0,9}\()/g;

/** Where a call is, when its line is known. */
export type Place = Pick<Call, 'file'> & Partial<Call>;

const fileOf = (node: string) =>
  node.slice(0, Math.max(0, node.lastIndexOf('#')));

/** Whether `unittest` takes a test: it knows no other than those of a class
 * that extends one. */
const isInCase = ({ parent }: Block) =>
  parent?.kind === 'class' &&
  parent.parent?.kind === 'file' &&
  has(parent, /^\s*class\s[^:(]*\((?!\s*(?:object\b|\)))/);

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

/** The same for something without a key. */
const once = <V>(compute: () => V) => {
  const at = oncePerKey(compute);
  return () => at('');
};

/** The function or class with each AI call, as a name. */
function holdersOf({
  read,
  calls,
}: {
  read: ReadonlyMap<string, ReadFile>;
  calls: readonly Call[];
}): Map<Call, string> {
  /** The block of each line of a file. */
  const holdsIn = oncePerKey((file) => {
    const holds = new Map<number, string>();
    const own = read.get(file);
    for (const block of own?.blocks ?? [])
      for (const { at, text } of block.lines) {
        const last = own!.lexed.lineAt(at + text.length);
        for (let n = own!.lexed.lineAt(at); n <= last; n++)
          holds.set(n, block.name);
      }
    return holds;
  });
  return new Map(
    calls.map((call) => {
      const { file, line } = call;
      return [call, nameIn(file, holdsIn(file).get(line) ?? WHOLE)];
    })
  );
}
/** The names that lead to a function in a graph: surely, or also by the name of
 * a method alone. */
function leadsIn(names: PythonNames['maybe']) {
  const graph = usersOf(names);
  return oncePerKey((to) => reachedFrom({ graph, from: [to] }));
}

/** For each test file or eval: whether it proves something about an AI call,
 * also when only `run` starts it. */
export type Proves = (
  file: string,
  by?: {
    isEval?: boolean;
    /** For a test that is no eval: whether it asks the model itself and judges
     * the answer, once it has all that it waits for. */
    isLive?: boolean;
    /** For an eval that proves nothing: whether it only looks if there is an
     * answer. */
    isWeak?: boolean;
    run?: TestRun;
  }
) => (call: Place) => boolean;
/** More commands with tests than this are not read. */
export const MAX_RUNS = 50;

export function pythonProofs({
  files,
  imports,
  calls,
  conftestsOf,
  tests: testFiles,
  settings,
}: {
  files: readonly { file: string; lexed: Lexed }[];
  imports: Pick<
    PythonGraph,
    'graph' | 'bound' | 'urls' | 'fileOf' | 'isHere' | 'packagesAbove'
  >;
  calls: readonly Call[];
  /** Each `conftest.py` that pytest loads for a file. */
  conftestsOf: (file: string) => readonly string[];
  /** Also those that only their runner knows, such as `tests.py`. */
  tests: ReadonlySet<string>;
  /** `pyproject.toml`, `pytest.ini`, … */
  settings: Parameters<typeof settingsLeaveOut>[0];
}): Proves {
  const aiFiles = new Set(calls.map((c) => c.file));
  if (aiFiles.size === 0) return () => () => false;
  const read = new Map<string, ReadFile>(
    files.map(({ file, lexed }) => [
      file,
      { lexed, blocks: blocksOf(lexed), bound: imports.bound.get(file) ?? [] },
    ])
  );
  const isTestFile = (file: string) =>
    testFiles.has(file) ||
    isTestPath(file) ||
    isEvalFile(file) ||
    path.posix.basename(file) === 'conftest.py';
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
  const holders = holdersOf({ read, calls });
  const leads = leadsIn(names.maybe);
  const surely = leadsIn(names.sure);
  /** Whether a package makes what a name in a file holds: `client = OpenAI()`. */
  const isOutside = (file: string, name: string): boolean => {
    const [line] = linesAt(nameIn(file, name));
    const made = /=\s*(\w+)[\w.]*\(/.exec(line?.text ?? '')?.[1];
    const by = read.get(file)?.bound.find((b) => b.local === made);
    return by?.to.length === 0 && !by.isLost;
  };
  const mocksOf = oncePerKey((file) =>
    mocksIn({
      ...imports,
      file: { file, ...read.get(file)! },
      exists: (n) => names.lines.has(n),
      isOutside,
    })
  );
  const replacedAt = oncePerKey((node) =>
    linesAt(node).map(mocksOf(fileOf(node)))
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
  /** Whether a line uses something of another package, or a fixture of a
   * plugin, that says that it asks for something. */
  const asksKit = (node: string, line: Line): boolean => {
    if (!MAY_ASK.test(line.text) && !FIXTURES.test(line.text)) return false;
    const file = fileOf(node);
    const { bound, lexed } = read.get(file)!;
    const isKnown = (name: string) =>
      [file, ...loadedFor(file)].some((f) => names.lines.has(nameIn(f, name)));
    const texts = stringsIn(lexed, line).map((t) => t.text);
    const isTest = /#test/.test(node) || isLineAt(node, FIXTURE);
    if (DEF.test(line.text) && isTest) {
      const cases = linesAt(node)
        .filter((l) => /\bparametrize\b/.test(l.text))
        .flatMap((l) => stringsIn(lexed, l).slice(0, 1))
        .flatMap((t) => t.text.match(/\w+/g) ?? []);
      texts.push(
        ...withoutTypes(line.text).parameters.filter((p) => !cases.includes(p))
      );
    } else if (!FIXTURES.test(line.text)) texts.length = 0;
    if (texts.some((name) => ASKS_FOR.test(name) && !isKnown(name)))
      return true;
    return [...line.text.matchAll(CHAIN)].some(([chain]) => {
      const all = chain.split(/\s*\.\s*/);
      const from = bound.find((b) => b.local === all[0]);
      return (
        ASKS_FOR.test(all.at(-1)!) &&
        from?.to.length === 0 &&
        !/^(?:pytest|unittest|mock|mark)$/.test(all[0])
      );
    });
  };
  const skipping = leadingTo((n) =>
    linesAt(n).some((l) => MAY_SKIP.test(l.text) || asksKit(n, l))
  );
  const leaving = leadingTo((n) =>
    linesAt(n).some(
      (l) =>
        SKIPS.test(l.text) ||
        (!/^\s*(?:@|(?:async\s+)?def\b)/.test(l.text) && asksKit(n, l))
    )
  );
  const unfinished = leadingTo((n) =>
    linesAt(n).some((l) => isOpenLine(read.get(fileOf(n))!.lexed, l))
  );
  const noTests = leadingTo((n) => isLineAt(n, NO_TEST));
  const doesAskKit = (n: string) => linesAt(n).some((l) => asksKit(n, l));
  const dropping = leadingTo(
    (n) => linesAt(n).some((l) => mayLeaveOut(l, MAY_SKIP)) || doesAskKit(n)
  );
  /** Taken once: a test may have thousands of lines that replace nothing. */
  const replacedBy = oncePerKey((node) => [
    ...new Set(replacedAt(node).flatMap(({ nodes }) => nodes)),
  ]);
  const replacing = oncePerKey((to) =>
    leadingTo((n) =>
      replacedBy(n).some((r) => r === ANYTHING || leads(to).has(r))
    )
  );
  /** An eval asks the model itself: so what the code on its way to a call calls,
   * or calls a method of, must be the real thing too:
   * `client`, `create`, `OpenAI`. Gives the names of the tests that may put
   * something else there, for an eval that starts with the names `from`. */
  const standInsNear = (from: readonly string[]) => {
    const nearby = once(() => [...reachedFrom({ graph: names.maybe, from })]);
    const doubtsIn = once(() =>
      nearby().filter(
        (n) =>
          isInTests.has(n) &&
          (isLineAt(n, STAND_IN_NAME) ||
            replacedAt(n).some((r) => r.nodes.length + r.outside.length > 0))
      )
    );
    return oncePerKey((to) => {
      const doubts = doubtsIn();
      if (doubts.length === 0) return new Set<string>();
      const onTheWay = nearby().filter(
        (n) => leads(to).has(n) && !isTestSide(fileOf(n))
      );
      // An address leads there without a name.
      const from = [...onTheWay, to];
      const used = reachedFrom({ graph: names.sure, from });
      const called = new Set<string>([ANYTHING]);
      for (const node of used)
        for (const { text } of linesAt(node))
          for (const [chain] of text.matchAll(CALLED))
            for (const name of chain.match(/\w+/g)!) called.add(name);
      /** The files with something in use: a file can be replaced whole. */
      const files = new Set([...used].map((n) => nameIn(fileOf(n), WHOLE)));
      const isUsed = (node: string) =>
        files.has(node) || called.has(node.replace(/^\.|^.*#/, ''));
      return reachedFrom({
        graph: users,
        from: doubts.filter(
          (n) =>
            isLineAt(n, STAND_IN_NAME) ||
            replacedAt(n).some(
              (r) => r.nodes.some(isUsed) || r.outside.some(isUsed)
            )
        ),
      });
    });
  };

  const isReplay = oncePerKey((node) => isLineAt(node, REPLAYS));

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
      const isOpen =
        doesAskKit(node) || names.maybe.get(node)!.some((n) => dropping.has(n));
      return { node, at: { file: from, block }, by: isOpen ? null : by, gives };
    });
  });
  const leftOutOf = settingsLeaveOut(settings);
  /** The names that have or give a mark by which tests are left out. */
  const markedBy = oncePerKey((marks) => {
    const by = new Set(marks.split(' ').filter(Boolean));
    return leadingTo((n) => isLeftOut(by, marksIn(linesAt(n))));
  });
  const ways = pythonWays({
    ...imports,
    files: read,
    calls,
    leadsTo: (call) => {
      const to = holders.get(call)!;
      return { leads: leads(to), surely: surely(to) };
    },
    leadsAny: reachedFrom({
      graph: usersOf(names.maybe),
      from: [...holders.values()],
    }),
    loadedFor,
    isTestSide,
  });
  /** A test file or an eval, whatever starts it: what happens before each of
   * its tests, and the calls that these may prove something about. */
  const readFile = oncePerKey((key) => {
    const mode = key.slice(0, key.indexOf(' ')) as Mode;
    const isEval = mode !== 'test';
    const file = key.slice(mode.length + 1);
    const own = read.get(file);
    if (!own) return null;
    const above = loadedFor(file).filter(isTestSide);
    const hooks = [file, ...above].flatMap(hooksOf);
    const tops = [file, ...above].map((f) => nameIn(f, TOP));
    /** The tops of what else is there for the tests and loads before them. */
    const loaded = [
      ...reachedFrom({
        graph: imports.graph,
        from: [file, ...above].flatMap((f) => [f, ...imports.packagesAbove(f)]),
      }),
    ]
      .filter((f) => isTestSide(f) && f !== file && !above.includes(f))
      .map((f) => nameIn(f, TOP));
    const nodes = [...tops, ...loaded, ...hooks.map((h) => h.node)];
    const standIns = isEval
      ? standInsNear([...nodes, ...own.blocks.map((b) => nameIn(file, b.name))])
      : null;
    const isReplaced = (call: Call, by: readonly string[]) => {
      const to = holders.get(call)!;
      return (
        by.some((n) => replacing(to).has(n) || standIns?.(to).has(n)) ||
        (isEval && by.some(isReplay))
      );
    };
    const reached = reachedFrom({ graph: imports.graph, from: [file] });
    const found = testsIn(own.blocks);
    // A script is one eval as a whole.
    const isScript = isEval && found.length === 0;
    const comesFrom = ways({
      file,
      before: [
        ...[file, ...above].map((f) => ({
          file: f,
          block: read.get(f)!.blocks[0],
        })),
        ...hooks.map((h) => h.at),
      ],
      mode,
      tests: () => tests.filter((t) => !t.isOut).map((t) => t.block),
    });
    const hasAsync =
      settings.texts.some(({ text }) => ASYNC.test(text)) ||
      [file, ...above].some((f) => ASYNC.test(read.get(f)!.lexed.code));
    const tests = (
      isScript
        ? [own.blocks.slice(0, 1)]
        : found.map((t) => [t, ...classesOf(t)])
    ).map((blocks) => {
      const by = (isScript ? own.blocks : blocks).map((b) =>
        nameIn(file, b.name)
      );
      let comesTo: ((call: Call) => Judged) | undefined;
      return {
        block: blocks[0],
        names: blocks.map((b) => b.name).reverse(),
        nodes: by,
        isOut:
          by.some((n) => unfinished.has(n)) ||
          (isEval
            ? by.some(
                (n) =>
                  isLineAt(n, IS_OFF) || (mode === 'eval' && leaving.has(n))
              )
            : by.some((n) => skipping.has(n)) ||
              // A class takes it over from the class that it extends.
              by.slice(1).some((n) => noTests.has(n)) ||
              (!hasAsync && has(blocks[0], /^\s*async\b/))),
        proves: (call: Call): Judged => {
          const judged = (comesTo ??= comesFrom(blocks))(call);
          const isProof =
            judged &&
            !isReplaced(call, by) &&
            // Of a live test only few come to a call, and this takes long.
            (mode !== 'live' || !isReplaced(call, nodes));
          return isProof ? judged : null;
        },
      };
    });
    return {
      file,
      hooks,
      tops,
      calls: calls.filter(
        (call) =>
          call.file !== file &&
          reached.has(call.file) &&
          !nodes.some((n) => replacing(holders.get(call)!).has(n)) &&
          (mode === 'live' || !isReplaced(call, nodes))
      ),
      isOut:
        nodes.some((n) => unfinished.has(n)) ||
        (isEval
          ? isLineAt(tops[0], IS_OFF)
          : tops.some((n) => skipping.has(n)) ||
            // A mark there is for the tests of that file.
            loaded.some((n) => leaving.has(n)) ||
            isLineAt(tops[0], NO_TEST) ||
            [file, ...above].some((f) =>
              RENAMES_SKIP.test(read.get(f)!.lexed.code)
            ) ||
            above.some((f) =>
              linesAt(nameIn(f, TOP)).some((line) =>
                isIgnoredBy({ line, lexed: read.get(f)!.lexed, file })
              )
            )),
      tests,
    };
  });
  const provenBy = (key: string, run?: TestRun): Map<Call, Judged> => {
    const own = readFile(key);
    const proven = new Map<Call, Judged>();
    if (!own || own.isOut) return proven;
    let tests = own.tests.filter((t) => !t.isOut);
    // A person starts an eval, with the options that it needs.
    if (key.startsWith('test ')) {
      const { marks, isOut, isTestOut } = leftOutOf(own.file, run);
      const by = allLeftOut([marks, ...own.hooks.map((h) => h.by)]);
      const marked = markedBy([...(by ?? [])].sort().join(' '));
      const given = own.hooks.flatMap((h) => h.gives);
      if (isOut || isLeftOut(by, given)) return proven;
      if (own.tops.some((n) => marked.has(n))) return proven;
      tests = tests.filter(
        (t) =>
          !isTestOut(t.names) &&
          !t.nodes.some((n) => marked.has(n)) &&
          (!run?.isUnittest || isInCase(t.block))
      );
    }
    let open = own.calls;
    for (const test of tests) {
      if (open.length === 0) break;
      for (const call of open) {
        const judged = test.proves(call);
        if (judged) proven.set(call, judged);
      }
      open = open.filter((c) => proven.get(c) !== 'sure');
    }
    return proven;
  };
  const runs = new Map<string, TestRun>();
  const provenIn = oncePerKey((key) => {
    const [own, by] = key.split('\n');
    const proven = provenBy(own, by ? runs.get(by) : undefined);
    return new Map(
      [...proven].map(([c, judged]) => [`${c.file}:${c.line}`, judged])
    );
  });
  return (file, { isEval, isLive, isWeak, run } = {}) => {
    const by = run ? JSON.stringify(run) : '';
    if (run && !runs.has(by)) {
      if (runs.size >= MAX_RUNS) return () => false;
      runs.set(by, run);
    }
    const mode: Mode = isEval ? 'eval' : isLive ? 'live' : 'test';
    const key = `${mode} ${file}\n${by}`;
    const wanted: Judged = isWeak ? 'weak' : 'sure';
    return ({ file: to, line }) =>
      provenIn(key).get(`${to}:${line}`) === wanted;
  };
}
