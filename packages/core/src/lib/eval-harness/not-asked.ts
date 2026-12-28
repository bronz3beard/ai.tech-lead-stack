/**
 * Whether a test says that the model was not asked:
 * `expect(create).not.toHaveBeenCalled()`. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, enclosingFunction, unwrap } from './ast';
import { chainOf } from './sure-uses';
import { lastName, namesOf } from './test-files';
import { numberIn, wantedOf } from './wanted-answers';

/** So much of a test is read after a call. */
const MAX_AFTER = 5_000;

/** The mock that `expect(create)` or `equal(create.mock.callCount(), 0)` looks
 * at, and whether it is only at how often it was asked. */
function lookedAt(call: ts.CallExpression) {
  let isCount = false;
  let x = call.arguments[0];
  for (;;) {
    if (!x) return undefined;
    x = unwrap(x);
    const isPart =
      ts.isPropertyAccessExpression(x) &&
      /^(?:mock|calls|length|callCount)$/.test(x.name.text);
    if (isPart) isCount = true;
    else if (!ts.isCallExpression(x)) return { mock: x, isCount };
    x =
      ts.isCallExpression(x) && lastName(x) === 'mocked'
        ? x.arguments[0]
        : (x as ts.CallExpression).expression;
  }
}
/** Whether it says that nothing asked the mock. */
function saysNever(call: ts.CallExpression, isCount: boolean): boolean {
  if (isCount)
    return wantedOf(call.arguments[0], numberIn).some(
      ({ value, text }) => value === 0 || text === '[]'
    );
  const whole = chainOf(call);
  if (!ts.isCallExpression(whole)) return false;
  const isNot = namesOf(whole).some((n) => n.text === 'not');
  const by = lastName(whole);
  return (
    by === 'notCalled' ||
    (isNot && /^to(?:HaveBeen|Be)Called$/.test(by)) ||
    (!isNot &&
      /^to(?:HaveBeen|Be)CalledTimes$/.test(by) &&
      numberIn(whole.arguments[0]) === 0)
  );
}

const CLEARS = /\b(?:mock(?:Clear|Reset)|(?:clear|reset|restore)AllMocks)$/;
/** `mockCreate`, `client.create` for `create` */
function isNamed(mock: ts.Expression, name: string): boolean {
  const asked = /\w+$/.exec(mock.getText())?.[0] ?? '';
  const own = asked.toLowerCase().replace(/mock|spy|stub|fake|fn|_/g, '');
  return own.endsWith(name.toLowerCase());
}
/** Whether the test says after a call that the function `name` was not asked. */
export function isUnasked(call: ts.CallExpression, name: string): boolean {
  if (!name) return false;
  const end = enclosingFunction(call)?.end ?? call.end;
  const last = Math.min(end, call.end + MAX_AFTER);
  for (const { node: c } of callsOf(call.getSourceFile())) {
    if (c.pos < call.end || c.end > last) continue;
    if (CLEARS.test(c.expression.getText())) return false;
    const at = lookedAt(c);
    if (at && isNamed(at.mock, name) && saysNever(c, at.isCount)) return true;
  }
  return false;
}
