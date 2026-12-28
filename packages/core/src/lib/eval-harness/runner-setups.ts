/**
 * What the settings of a test runner start before the tests, and what that
 * replaces: a server of msw in a setup file, another package under the name of
 * the client, an address of this machine for the model. Syntax only, pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { callsOf, oncePer, unwrap } from './ast';
import { bindingOf, literalText } from './classify-provider';
import { reachedFrom, resolveImport } from './import-graph';
import { under } from './package-scripts';
import { ANY_REQUEST, type Mocks } from './test-mocks';
import { type Repo, runsOf, takes } from './test-runs';
import { isAssignment } from './variables';

type Sources = ReadonlyMap<string, ts.SourceFile>;

const STARTS =
  /^(?:setupFiles(?:AfterEnv)?|globalSetup|setupTestFrameworkScriptFile|require|preload)$/;
const RENAMES = /^(?:alias|moduleNameMapper)$/;
const OF_MODEL =
  /^(?:OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE|MISTRAL|COHERE|GROQ|LLM|AI|MODEL)$/;
/** `OPENAI_BASE_URL`, `AZURE_OPENAI_ENDPOINT`, `LLM_API_HOST` */
function isAddress(name: string): boolean {
  const words = name.split('_');
  return (
    /^(?:URL|BASE|HOST|ENDPOINT)$/.test(words.pop()!) &&
    words.some((w) => OF_MODEL.test(w))
  );
}
/** An address of another machine. */
const IS_FAR = /^\w+:\/\/(?!localhost\b|127\.|0\.0\.0\.0|\[::1\])/;

/** The texts in a value, those that are nested less first. */
function textsIn(root: ts.Node): string[] {
  const out: string[] = [];
  const todo = [root];
  // The list grows while it is read.
  for (const n of todo) {
    const text = ts.isExpression(n) ? literalText(n) : null;
    if (text !== null) out.push(text);
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return out;
}
const nameIn = (n: ts.PropertyName | ts.Expression) =>
  n
    .getText()
    .split('.')
    .at(-1)!
    .replace(/['"`\]]/g, '');

/** The packages that get another file: `{ '^openai$': './test/openai.ts' }`,
 * `[{ find: 'openai', replacement: … }]`. */
const renamedIn = (v: ts.Expression): string[] => {
  const all: [string, string[]][] = ts.isObjectLiteralExpression(v)
    ? v.properties.map((p) => [
        p.name?.getText() ?? '',
        ts.isPropertyAssignment(p) ? textsIn(p.initializer) : [],
      ])
    : ts.isArrayLiteralExpression(v)
      ? v.elements.map(textsIn).map(([name = '', ...to]) => [name, to])
      : [];
  return all.flatMap(([name, to]) => {
    // `'^openai$'`, `'openai/(.*)'`
    const own = name.replace(/['"^$]|\/?\(\.\*\)/g, '');
    const isSame = to.some((t) =>
      `${t.split('node_modules/').at(-1)}/`.startsWith(`${own}/`)
    );
    return isSame ? [] : [own];
  });
};

/** What a file says of the runner and of the address of the model, and whether
 * it starts a server. */
const readSetup = oncePer((sf: ts.SourceFile) => {
  const starts: string[][] = [];
  const packages: string[][] = [];
  let mayBeNear = false;
  const set = (name: string, value: ts.Expression) => {
    const v = unwrap(value);
    const given = (ts.isIdentifier(v) ? bindingOf(v) : null) ?? v;
    if (isAddress(name)) mayBeNear ||= !IS_FAR.test(literalText(given) ?? '');
    if (STARTS.test(name)) starts.push(textsIn(v));
    if (RENAMES.test(name)) packages.push(renamedIn(v));
  };
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n)) set(nameIn(n.name), n.initializer);
    if (isAssignment(n)) set(nameIn(n.left), n.right);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const hasServer = callsOf(sf).some((c) =>
    /^(?:createServer|listen|serve)$/.test(c.callee)
  );
  return {
    starts: starts.flat(),
    packages: packages.flat(),
    mayBeNear,
    hasServer,
  };
});

/** Each of these tests, with the settings of each runner in a script that may
 * take it. */
export function runsOfTests(tests: readonly string[], repo: Repo) {
  const runners = repo.manifests.flatMap(({ dir, scripts }) =>
    Object.values(scripts).flatMap(
      (run) => runsOf({ run, dir, sure: true }, repo).runners
    )
  );
  return tests.flatMap((file) =>
    runners
      .filter((runner) => takes(runner, file) !== 'no')
      .map((runner) => [file, runner.takes?.settings ?? []] as const)
  );
}

/** The mocks of each file, with what the settings of its runner replace. Of
 * more than one run the one that replaces the least counts. */
export function withSetups({
  runs,
  mocks,
  graph,
  sources,
}: {
  /** Each file that a runner runs, with the settings of that runner. */
  runs: Iterable<readonly [string, readonly ts.SourceFile[]]>;
  mocks: ReadonlyMap<string, Mocks>;
  graph: ReadonlyMap<string, readonly string[]>;
  sources: Sources;
}): Map<string, Mocks> {
  const replacedIn = oncePer((settings: ts.SourceFile): Mocks[] => {
    const { starts } = readSetup(settings);
    const dir = path.posix.dirname(settings.fileName);
    const from = starts.flatMap((text) => {
      const place = under(dir, text.replace(/^<rootDir>\/?/, './'));
      const specifier = `./${place}`;
      return resolveImport({ from: '', specifier, files: sources }) ?? [];
    });
    const files = [...reachedFrom({ graph, from })];
    const said = [settings, ...files.map((f) => sources.get(f)!)].map(
      readSetup
    );
    // An address of this machine may be that of a gateway to a real model.
    const isFake =
      said.some((s) => s.mayBeNear) && said.some((s) => s.hasServer);
    const packages = said.flatMap((s) => s.packages);
    return [
      {
        some: new Set(),
        all: new Set(),
        packages: new Set([...packages, ...(isFake ? [ANY_REQUEST] : [])]),
      },
      ...files.flatMap((file) => mocks.get(file) ?? []),
    ];
  });
  const found = new Map<string, Mocks[]>();
  for (const [file, settings] of runs) {
    const all = [mocks.get(file) ?? [], ...settings.flatMap(replacedIn)].flat();
    const merged: Mocks = {
      some: new Set(all.flatMap((m) => [...m.some])),
      all: mocks.get(file)?.all ?? new Set(),
      packages: new Set(all.flatMap((m) => [...(m.packages ?? [])])),
    };
    found.set(file, [...(found.get(file) ?? []), merged]);
  }
  const sizeOf = (m: Mocks) => m.some.size + (m.packages?.size ?? 0);
  const least = [...found].map(
    ([file, all]) =>
      [file, all.sort((a, b) => sizeOf(a) - sizeOf(b))[0]] as const
  );
  return new Map([...mocks, ...least]);
}
