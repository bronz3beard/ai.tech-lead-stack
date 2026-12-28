/**
 * What a test sets for all its tests: `vi.stubEnv('AI_OFF', '1')`, and `test` for
 * `NODE_ENV`, which vitest and jest set themselves. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, importsOf, oncePer } from './ast';
import { literalText } from './classify-provider';
import { UNKNOWN, type Value } from './given-values';
import { lastName } from './test-files';
import { isAssignment } from './variables';

const SETTING = /^process\.env\.(\w+)$/;
const nameOf = (e: ts.Node) => SETTING.exec(e.getText())?.[1];

/** The name that a node sets, and the text that it gets. */
function setBy(n: ts.Node): [string | undefined, Value] | null {
  const written = (e: ts.Expression | undefined) =>
    (e && literalText(e)) ?? UNKNOWN;
  if (isAssignment(n)) return [nameOf(n.left), written(n.right)];
  if (ts.isDeleteExpression(n)) return [nameOf(n.expression), undefined];
  if (!ts.isCallExpression(n) || lastName(n) !== 'stubEnv') return null;
  const [name, value] = n.arguments;
  return [name && (literalText(name) ?? undefined), written(value)];
}

/** Each name that a test sets → its text; not known for one that only some of
 * its tests set, or that gets more than one text. */
export const switchesIn = oncePer(
  (sf: ts.SourceFile): ReadonlyMap<string, Value> => {
    const out = new Map<string, Value>();
    const isRunners =
      importsOf(sf).some((i) =>
        /^(?:vitest|@jest\/globals)$/.test(i.specifier)
      ) || callsOf(sf).some((c) => c.receiver === 'jest');
    if (isRunners) out.set('NODE_ENV', 'test');
    const visit = (n: ts.Node, isForAll: boolean): void => {
      const [name, text] = setBy(n) ?? [];
      if (name) {
        const isSame = !out.has(name) || out.get(name) === text;
        out.set(name, isForAll && isSame ? text : UNKNOWN);
      }
      // `beforeEach(() => { … })`
      const isHook =
        ts.isCallExpression(n.parent ?? n) &&
        /^before(?:Each|All)?$/.test(lastName(n.parent as ts.CallExpression));
      const isPart = ts.isFunctionLike(n) ? !isHook : ts.isIfStatement(n);
      ts.forEachChild(n, (c) => visit(c, isForAll && !isPart));
    };
    visit(sf, true);
    return out;
  }
);
