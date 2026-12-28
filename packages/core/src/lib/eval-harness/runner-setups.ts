/**
 * What the settings of a test runner start before the tests, and what that
 * replaces: a server of msw in a setup file, another package under the name of
 * the client, an address of this machine for the model. Syntax only, pure.
 */
import path from 'node:path';

import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { bindingOf, literalText } from './classify-provider';
import { reachedFrom, resolveImport } from './import-graph';
import { under } from './package-scripts';
import { ANY_REQUEST, type Mocks } from './test-mocks';
import { isAssignment } from './variables';

type Sources = ReadonlyMap<string, ts.SourceFile>;

const STARTS =
  /^(?:setupFiles(?:AfterEnv)?|globalSetup|setupTestFrameworkScriptFile|require|preload)$/;
const RENAMES = /^(?:alias|moduleNameMapper)$/;
/** `OPENAI_BASE_URL`, `AZURE_OPENAI_ENDPOINT`, `LLM_API_HOST` */
const ADDRESS =
  /(?:^|_)(?:OPENAI|ANTHROPIC|CLAUDE|GEMINI|GOOGLE|MISTRAL|COHERE|GROQ|LLM|AI|MODEL)(?:_[A-Z]+)*_(?:URL|BASE|HOST|ENDPOINT)$/;
/** An address of this machine, except that of Ollama, which is a real model. */
const IS_NEAR =
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?!:11434)|\b(?:port|server|mock)\b/i;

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

/** What a file says of the runner and of the address of the model. */
const readSetup = oncePer((sf: ts.SourceFile) => {
  const starts: string[] = [];
  const packages = new Set<string>();
  const set = (name: string, value: ts.Expression) => {
    const v = unwrap(value);
    const given = (ts.isIdentifier(v) ? bindingOf(v) : null) ?? v;
    if (ADDRESS.test(name) && IS_NEAR.test(given.getText()))
      packages.add(ANY_REQUEST);
    if (STARTS.test(name)) starts.push(...textsIn(v));
    if (!RENAMES.test(name)) return;
    const names = ts.isObjectLiteralExpression(v)
      ? v.properties.map((p) => p.name?.getText() ?? '')
      : textsIn(v);
    // `'^openai$'`, `'openai/(.*)'`
    for (const n of names) packages.add(n.replace(/['"^$]|\/?\(\.\*\)/g, ''));
  };
  const visit = (n: ts.Node): void => {
    if (ts.isPropertyAssignment(n)) set(nameIn(n.name), n.initializer);
    if (isAssignment(n)) set(nameIn(n.left), n.right);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { starts, packages };
});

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
    const { starts, packages } = readSetup(settings);
    const dir = path.posix.dirname(settings.fileName);
    const from = starts.flatMap((text) => {
      const place = under(dir, text.replace(/^<rootDir>\/?/, './'));
      const specifier = `./${place}`;
      return resolveImport({ from: '', specifier, files: sources }) ?? [];
    });
    const none: Mocks = { some: new Set(), all: new Set() };
    return [
      { ...none, packages },
      ...[...reachedFrom({ graph, from })].flatMap((file) =>
        [
          mocks.get(file) ?? [],
          { ...none, packages: readSetup(sources.get(file)!).packages },
        ].flat()
      ),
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
