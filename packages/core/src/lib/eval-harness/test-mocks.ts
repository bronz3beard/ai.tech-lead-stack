/**
 * What the tests replace. A file that a test mocks is no way from that test to
 * the code behind it; one that it may replace only in part is no proof. Pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { type CallRef, callsOf, importsOf, pathsIn } from './ast';
import { declaredAs } from './classify-provider';
import {
  codeImportsOf,
  importTargets,
  reaches,
  resolveImport,
  usersOf,
} from './import-graph';
import type { Manifest } from './package-scripts';
import { hasTest } from './test-files';

type Sources = ReadonlyMap<string, ts.SourceFile>;

export interface Mocks {
  /** The files whose real code need not run. */
  some: ReadonlySet<string>;
  /** Those of them whose real code surely does not. */
  all: ReadonlySet<string>;
  /** The packages that it replaces, and `ANY_REQUEST`. */
  packages?: ReadonlySet<string>;
}
/** Stands for all requests of a program. */
export const ANY_REQUEST = '*';
/** They answer in the place of a server or a model. */
const ANSWERS =
  /^(?:ai\/test|nock|msw(?:\/.*)?|(?:\w+-)?fetch-mock|@pollyjs\/.*)$/;
/** `globalThis.fetch = …`, `vi.stubGlobal('fetch', …)`, `spyOn(globalThis, 'fetch')` */
const REPLACES_FETCH =
  /\.fetch\s*=(?!=)|\b(?:stubGlobal|spyOn|method|stub)\(\s*(?:\w+,\s*)?['"`]fetch['"`]/;

/** The files at the relative paths that a file names, but not by an import. */
export const namedBy = (sf: ts.SourceFile, files: Sources): string[] =>
  pathsIn(sf).flatMap(
    (specifier) => resolveImport({ from: sf.fileName, specifier, files }) ?? []
  );

/** The module of `'./a'` and of `import('./a')`. */
function moduleIn(e: ts.Expression | undefined): string | null {
  if (e && ts.isStringLiteralLike(e)) return e.text;
  const isImport =
    e &&
    ts.isCallExpression(e) &&
    e.expression.kind === ts.SyntaxKind.ImportKeyword;
  return isImport ? moduleIn(e.arguments[0]) : null;
}

/** The modules that a value comes from: those it names, and those of the
 * variables in it (`const chat = new Chat()`). */
function modulesOf(value: ts.Node, seen = new Set<ts.Node>()): string[] {
  if (seen.has(value)) return [];
  seen.add(value);
  if (ts.isStringLiteralLike(value)) return [value.text];
  const out: string[] = [];
  if (ts.isIdentifier(value)) {
    const d = declaredAs(value);
    if (d && ts.isVariableDeclaration(d) && d.initializer)
      out.push(...modulesOf(d.initializer, seen));
    for (const i of d === undefined ? importsOf(value.getSourceFile()) : []) {
      const names = [
        i.namespace,
        i.defaultName,
        ...i.named.map((n) => n.local),
      ];
      if (names.includes(value.text)) out.push(i.specifier);
    }
  }
  ts.forEachChild(value, (n) => void out.push(...modulesOf(n, seen)));
  return out;
}

/** `spyOn(llm, 'go')`, `sinon.stub(llm, 'go')`, `mock.method(llm, 'go')` */
const isSpy = ({ callee, receiver }: CallRef) =>
  /^(?:spyOn|stub|replaceProperty)$/.test(callee) ||
  (callee === 'method' && receiver === 'mock');

/** `jest.mock('./a')` or `vi.mock('./a', () => ({ … }))` for the whole file. A
 * factory with a parameter gets the real module. */
function isWhole({ callee, receiver, node }: CallRef): boolean {
  const [, how] = node.arguments;
  const isPlain =
    !how ||
    ((ts.isArrowFunction(how) || ts.isFunctionExpression(how)) &&
      how.parameters.length === 0);
  return (
    callee === 'mock' &&
    /^(?:jest|vi|vitest)$/.test(receiver ?? '') &&
    isPlain &&
    ts.isExpressionStatement(node.parent) &&
    ts.isSourceFile(node.parent.parent)
  );
}

/** What each file mocks: by itself and, for a test, by a helper that it imports
 * and by a file that nothing imports, for it may run before all tests. */
export function mocksOf({
  tests,
  sources,
  manifests,
  graph,
}: {
  tests: readonly string[];
  sources: Sources;
  manifests: readonly Manifest[];
  graph: ReadonlyMap<string, readonly string[]>;
}): Map<string, Mocks> {
  const targets = importTargets({ sources, manifests });
  const own = [...sources].flatMap(([file, sf]) => {
    const packages = new Set<string>();
    if (
      codeImportsOf(sf).some((i) => ANSWERS.test(i)) ||
      REPLACES_FETCH.test(sf.text)
    )
      packages.add(ANY_REQUEST);
    const calls = callsOf(sf).flatMap((call) => {
      const [what] = call.node.arguments;
      const isMock = /mock/i.test(call.node.expression.getText());
      const mocked = isMock ? moduleIn(what) : null;
      const modules = isSpy(call) && what ? modulesOf(what) : [mocked ?? []];
      return modules.flat().flatMap((specifier) => {
        const real = resolveImport({ from: file, specifier, files: sources });
        const files = targets(file, specifier);
        if (files.length === 0) packages.add(specifier);
        return files.map((f) => ({
          f,
          isWhole: f === real && isWhole(call),
        }));
      });
    });
    const named = namedBy(sf, sources);
    const isOnlyMocked = (f: string) => {
      const { dir, base } = path.posix.parse(f);
      return (
        !sources.has(path.posix.join(dir, '__mocks__', base)) &&
        // `requireActual('./a')` and `unmock('./a')` name it again.
        named.filter((n) => n === f).length < 2
      );
    };
    const some = new Set(calls.map((c) => c.f));
    const all = calls.filter((c) => c.isWhole && isOnlyMocked(c.f));
    return some.size + packages.size > 0
      ? [{ file, some, all: new Set(all.map((c) => c.f)), packages }]
      : [];
  });
  // Jest takes `__mocks__/ai.ts` for the package `ai` without being asked.
  const byHand = [...sources.keys()].flatMap((file) => {
    const [, dir, name] = /^(.*?)__mocks__\/(.+)\.\w+$/.exec(file) ?? [];
    const specifier = `./${name}`;
    const isFile =
      !name || !!resolveImport({ from: `${dir}x`, specifier, files: sources });
    return isFile ? [] : [name];
  });
  const out = new Map<string, Mocks>(own.map((m) => [m.file, m]));
  const users = usersOf(graph);
  const shared = own.filter(
    ({ file }) =>
      !/\.(?:test|spec)\.\w+$/.test(file) && !hasTest(sources.get(file)!)
  );
  for (const test of tests) {
    const add = (some: Iterable<string>, packages: Iterable<string>) => {
      const before = out.get(test);
      out.set(test, {
        some: new Set([...(before?.some ?? []), ...some]),
        all: before?.all ?? new Set(),
        packages: new Set([...(before?.packages ?? []), ...packages]),
      });
    };
    if (byHand.length > 0) add([], byHand);
    for (const { file, some, packages } of shared)
      if (!users.has(file) || reaches({ graph, from: test, to: file }))
        add(some, packages);
  }
  return out;
}
