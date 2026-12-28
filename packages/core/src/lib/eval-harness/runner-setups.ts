/**
 * What the settings of a test runner start before the tests, and what that
 * replaces: a server of msw in a setup file. Syntax only, pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { literalText } from './classify-provider';
import { reachedFrom, resolveImport } from './import-graph';
import { under } from './package-scripts';
import type { Mocks } from './test-mocks';
import { isAssignment } from './variables';

type Sources = ReadonlyMap<string, ts.SourceFile>;

const STARTS =
  /^(?:setupFiles(?:AfterEnv)?|globalSetup|setupTestFrameworkScriptFile|require|preload)$/;

const textsIn = (root: ts.Node): string[] => {
  const text = ts.isExpression(root) ? literalText(root) : null;
  if (text !== null) return [text];
  const out: string[] = [];
  ts.forEachChild(root, (n) => void out.push(...textsIn(n)));
  return out;
};
const nameIn = (n: ts.PropertyName | ts.Expression) =>
  n
    .getText()
    .split('.')
    .at(-1)!
    .replace(/['"`\]]/g, '');

/** The files that the settings name, as they are written there. */
const startsIn = (sf: ts.SourceFile): string[] => {
  const out: string[] = [];
  const set = (name: string, value: ts.Expression) => {
    if (STARTS.test(name)) out.push(...textsIn(unwrap(value)));
  };
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n)) set(nameIn(n.name), n.initializer);
    if (isAssignment(n)) set(nameIn(n.left), n.right);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
};

/** The mocks of each file, with what the settings of its runner replace. */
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
    const dir = path.posix.dirname(settings.fileName);
    const from = startsIn(settings).flatMap((text) => {
      const place = under(dir, text.replace(/^<rootDir>\/?/, './'));
      const specifier = `./${place}`;
      return resolveImport({ from: '', specifier, files: sources }) ?? [];
    });
    return [...reachedFrom({ graph, from })].flatMap(
      (file) => mocks.get(file) ?? []
    );
  });
  const out = new Map(mocks);
  for (const [file, settings] of runs) {
    const own = mocks.get(file);
    const all = [own ?? [], ...settings.flatMap(replacedIn)].flat();
    out.set(file, {
      some: new Set(all.flatMap((m) => [...m.some])),
      all: own?.all ?? new Set(),
      packages: new Set(all.flatMap((m) => [...(m.packages ?? [])])),
    });
  }
  return out;
}
