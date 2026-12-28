/**
 * Which Python tests reach which files, and where the script cannot tell.
 * A test counts only by a name every runner collects; anything that might run
 * a file some other way makes its missing gate unknown, never absent. Pure.
 */
import path from 'node:path';

import { reachedFrom } from './import-graph';
import { lex } from './lex';
import { type PythonFile, pythonGraph } from './python-imports';
import { isAllOpen } from './python-open';
import { MAX_RUNS, type Proves, pythonProofs } from './python-proofs';
import { settingsLeaveOut, type TestRun } from './python-settings';
import type { Call } from './python-ways';
import { isTestPath } from './walk';

interface Text {
  file: string;
  text: string;
}
const isPython = (file: string) => file.endsWith('.py');
/** Collected by pytest. */
const isCollected = (file: string) =>
  /^test_.*\.py$|_test\.py$/.test(path.posix.basename(file));
/** Django's `tests.py`: only `unittest` takes it, and pytest when told to. */
const isForUnittest = (file: string) =>
  /^test.*\.py$/.test(path.posix.basename(file));
/** May hold tests: a helper, a renamed test file. */
const mayTest = ({ file, lexed }: PythonFile) =>
  isTestPath(file) ||
  /^tests?[^/]*\.py$/.test(path.posix.basename(file)) ||
  /\bdef\s{1,9}test|\bTestCase\b/.test(lexed.code);

/** The `manage.py` of Django where `manage.py test` runs what Django finds: no
 * runner and no command of the project stands in its place. */
function managersIn(files: readonly PythonFile[]): Set<string> {
  const isOther = files.some(
    ({ file, lexed }) =>
      /(?:^|\/)management\/commands\/test\.py$/.test(file) ||
      /^[ \t]*TEST_RUNNER\b/m.test(lexed.code)
  );
  const own = files.filter(
    ({ file, lexed }) =>
      path.posix.basename(file) === 'manage.py' &&
      lexed.strings.some((s) => s.text === 'DJANGO_SETTINGS_MODULE')
  );
  return new Set(isOther ? [] : own.map((f) => path.posix.dirname(f.file)));
}

/** The folders above a file, without the root. */
const foldersOf = (file: string) =>
  file
    .split('/')
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join('/'));

/** Each `conftest.py` in a test's folder and above: pytest loads them. */
const conftests = (test: string, files: ReadonlySet<string>) => {
  const out: string[] = [];
  for (let d = path.posix.dirname(test); ; d = path.posix.dirname(d)) {
    const file = path.posix.join(d, 'conftest.py');
    if (files.has(file) && file !== test) out.push(file);
    if (d === '.') return out;
  }
};

/** What a string may name: `svc.app:main`, `svc/app.py`, `app:main`, and one
 * word after `-m` or `-p`. */
function namesIn(text: string): string[] {
  const out = [...text.matchAll(/-[mp]\s{1,9}(\w{1,200})/g)].map((m) => m[1]);
  for (const m of text.matchAll(/[\w./]+/g)) {
    const next = m.index + m[0].length;
    if (/[./]/.test(m[0]) || /^:\w/.test(text.slice(next, next + 2)))
      out.push(m[0]);
  }
  return out;
}

/** `package_dir={"pkg": "lib"}`: a package whose folder has another name. An
 * empty name (`"" = "src"`) only sets the root. */
function mapsPackages(text: string): boolean {
  return [...text.matchAll(/(\[[\w.-]{0,99})?\bpackage[-_]dir\b/g)].some(
    (m) => {
      const rest = text.slice(m.index + m[0].length, m.index + 1_000);
      const end = m[1]
        ? /\n\s*(?:\n|\[)/
        : /^[^{]{0,9}\{/.test(rest)
          ? /\}/
          : /\n\S/;
      const own = rest.slice(0, end.exec(rest)?.index);
      return /(?:^|[\s{,])["']?[\w.]+["']?\s{0,9}[=:]\s{0,9}["']?\w/.test(own);
    }
  );
}
const PROJECT_NAME = /^\s{0,9}name\s{0,9}=\s{0,9}["']?([\w.-]{1,200})/gm;

export interface PythonTests {
  graph: Map<string, string[]>;
  tests: string[];
  /** Whether a test file, or an eval, proves something about an AI call: one of
   * `runs` or the settings start it, or only the `run` that is given. */
  proves: Proves;
  /** `unittest` runs every test found: it knows no `*_test.py`, no
   * `conftest.py`, no test outside a `TestCase` and no folder without an
   * `__init__.py`. */
  unittestFits: boolean;
  /** Whether a test could reach `file` in a way the graph does not show. */
  mayReach: (file: string) => boolean;
}

export function pythonTests({
  texts,
  unread,
  configs = { texts: [], skipped: [] },
  projects,
  calls = [],
  runs = [],
}: {
  /** Code and tests in any language that is not parsed. */
  texts: readonly Text[];
  unread: readonly string[];
  /** `pyproject.toml`, `pytest.ini`, … */
  configs?: { texts: readonly Text[]; skipped: readonly string[] };
  projects: readonly string[];
  /** The AI calls in Python. */
  calls?: readonly Call[];
  /** The commands with tests in the workflows. */
  runs?: readonly TestRun[];
}): PythonTests {
  const files = texts
    .filter((t) => isPython(t.file))
    .map((t) => ({ ...t, lexed: lex(t) }))
    // With nothing but open tests it counts as not there.
    .filter(
      (t) => !((isCollected(t.file) || isForUnittest(t.file)) && isAllOpen(t))
    )
    .map(({ file, lexed }) => ({ file, lexed }));
  const missing = unread.filter(isPython);
  const settings = [
    ...configs.texts,
    ...texts.filter((t) => path.posix.basename(t.file) === 'setup.py'),
  ];
  const names = new Set(
    settings.flatMap((c) =>
      [...c.text.matchAll(PROJECT_NAME)].map((m) => m[1].replace(/[.-]/g, '_'))
    )
  );
  const imports = pythonGraph({ files, unread: missing, projects, names });
  const { graph, unresolved, fileOf } = imports;
  const all = new Set(files.map((f) => f.file));
  const bySettings = {
    texts: configs.texts,
    unread: configs.skipped,
    known: new Set(
      files
        .filter((f) => path.posix.basename(f.file) === 'conftest.py')
        .flatMap((f) => f.lexed.strings.map((s) => s.text))
        .filter((text) => /^--\w/.test(text))
    ),
  };
  const leftOutOf = settingsLeaveOut(bySettings);
  const managers = managersIn(files);
  const isKnown = (run: TestRun) =>
    !run.isDjango || managers.has(run.dir || '.');
  /** The commands of the workflows and, where nothing speaks of pytest, the one
   * that Django has for its tests. */
  const hasPytest =
    runs.some((r) => !r.isUnittest) ||
    configs.texts.some((c) => /pytest/.test(c.file + c.text));
  const byDjango = [...(hasPytest ? [] : managers)].map((dir) => ({
    isUnittest: true,
    isDjango: true,
    dir,
    words: [],
  }));
  const runners = [
    ...new Map(
      [...runs.filter(isKnown), ...byDjango].map((r) => [JSON.stringify(r), r])
    ).values(),
  ].slice(0, MAX_RUNS);
  const isTest = ({ file, lexed }: PythonFile) =>
    isCollected(file) ||
    (isForUnittest(file) &&
      /\bdef\s{1,9}test/.test(lexed.code) &&
      [undefined, ...runners].some((run) => !leftOutOf(file, run).isOut));
  const taken = new Set(files.filter(isTest).map((f) => f.file));
  const tests = [...taken].sort();
  const others = files.filter((f) => !taken.has(f.file) && mayTest(f));
  for (const test of tests)
    graph.set(
      test,
      [...new Set([...graph.get(test)!, ...conftests(test, all)])].sort()
    );
  /** Files another file names in a string: a mock, a settings module, a
   * command line. Whoever loads them may be run by a test. */
  const named = new Set<string>();
  /** Files by module name; a package's by its folder. */
  const byName = new Map<string, string[]>();
  for (const f of all) {
    const own = path.posix.basename(f, '.py');
    const name = /^__(?:init|main)__$/.test(own)
      ? path.posix.basename(path.posix.dirname(f))
      : own;
    byName.set(name, [...(byName.get(name) ?? []), f]);
  }
  const addNamed = (name: string, from: string) => {
    const parts = name.split(/[./]+/).filter((p) => p !== '');
    const isFile = name.endsWith('.py');
    const last = parts.at(isFile ? -2 : -1) ?? '';
    const dotted = parts.slice(0, 20).join('.');
    const found: (string | null)[] =
      isFile || parts.length === 1
        ? [...(byName.get(last) ?? [])]
        : [fileOf(dotted), fileOf(`${dotted}.__main__`)];
    // `patch("client.ask")` where only `svc/client.py` exists: a path set
    // elsewhere may still make it that file.
    if (found.every((f) => !f) && isTestPath(from))
      found.push(...parts.slice(0, 20).flatMap((p) => byName.get(p) ?? []));
    for (const f of found) if (f && f !== from) named.add(f);
  };
  for (const { file, lexed } of files)
    for (const { text } of lexed.strings) {
      // One word is a module only where tests are: `["-m", "svc"]`.
      const words = isTestPath(file) && /^\w{1,200}$/.test(text) ? [text] : [];
      for (const name of [...words, ...namesIn(text)]) addNamed(name, file);
    }
  for (const { file, text } of configs.texts)
    for (const name of namesIn(text)) addNamed(name, file);
  const starts = [...tests, ...others.map((o) => o.file)];
  const tested = reachedFrom({ graph, from: starts });
  const lost =
    missing.some(isTestPath) ||
    configs.skipped.length > 0 ||
    settings.some((c) => mapsPackages(c.text) || /doctest/.test(c.text)) ||
    [...tested].some((f) => unresolved.has(f));
  const maybe = reachedFrom({
    graph,
    from: [...others.map((o) => o.file), ...named],
  });
  const unittestFits =
    !files.some((f) => path.posix.basename(f.file) === 'conftest.py') &&
    files
      .filter((f) => taken.has(f.file))
      .every(
        ({ file, lexed }) =>
          isForUnittest(file) &&
          /TestCase\b/.test(lexed.code) &&
          foldersOf(file).every((d) => all.has(`${d}/__init__.py`))
      );
  const provenBy = pythonProofs({
    files,
    imports,
    calls,
    // pytest loads them, a script does not.
    conftestsOf: (file) =>
      isTestPath(file) || taken.has(file) ? conftests(file, all) : [],
    tests: taken,
    settings: bySettings,
  });
  // A path in a command goes before the folders that the settings name.
  const proves: Proves = (file, by = {}) =>
    by.isEval || by.isLive || by.run
      ? by.run && !isKnown(by.run)
        ? () => false
        : provenBy(file, by)
      : (call) =>
          provenBy(file)(call) ||
          runners.some((run) => provenBy(file, { run })(call));
  return {
    graph,
    tests,
    proves,
    unittestFits,
    mayReach: (file) => lost || maybe.has(file),
  };
}
