/**
 * Whether a test says that the model was not asked:
 * `expect(create).not.toHaveBeenCalled()`. A mock is that of the model when it
 * stands where the app asks the model, not by its name. TypeScript AST only,
 * pure.
 */
import ts from 'typescript';

import { callsOf, enclosingFunction, oncePer, unwrap } from './ast';
import { isFunction } from './callees';
import { declaredAs, literalText } from './classify-provider';
import { nodesIn } from './goes-round';
import { chainOf, isAround } from './sure-uses';
import { lastName, namesOf } from './test-files';
import { historyOf, readsOf } from './variables';
import { numberIn, wantedOf } from './wanted-answers';

/** Two names tell `completions.create` from `tickets.create`. */
const NAMES = 2;
/** So far around a use is looked for them, so many uses of a mock are read, and
 * so much of a test after a call. */
const MAX_UP = 50;
const MAX_USES = 2_000;
const MAX_AFTER = 5_000;

/** `create`, `completions` for `client.chat.completions.create`, and `client`
 * as its root. */
function membersOf(e: ts.Node) {
  const members: string[] = [];
  let x = e;
  while (
    isAround(x) ||
    ts.isCallExpression(x) ||
    ts.isElementAccessExpression(x) ||
    ts.isPropertyAccessExpression(x)
  ) {
    if (ts.isPropertyAccessExpression(x) && x.name.text !== 'prototype')
      members.push(x.name.text);
    x = (x as ts.PropertyAccessExpression).expression;
  }
  const root = ts.isIdentifier(x) ? x : undefined;
  return { members, root, all: [...members, root?.text ?? ''] };
}

/** The names under which a value is given: `create`, `completions` for
 * `{ completions: { create: mock } }`. */
function namesAround(use: ts.Node): string[] {
  const out: string[] = [];
  let n = use;
  for (let i = 0; i < MAX_UP && out.length < NAMES && n.parent; i++) {
    const { parent: p } = n;
    if (
      ts.isObjectLiteralElement(p) ||
      ts.isClassElement(p) ||
      ts.isVariableDeclaration(p)
    )
      out.push((p.name && literalText(p.name)) ?? p.name?.getText() ?? '');
    if (ts.isBinaryExpression(p) && p.right === n)
      out.push(...membersOf(p.left).all);
    if (ts.isCallExpression(p) && lastName(p) === 'stubGlobal')
      out.push(literalText(p.arguments[0]) ?? '');
    n = p;
  }
  return out;
}
/** `create`, `completions` for `vi.spyOn(client.chat.completions, 'create')`. */
function spiedOn(value: ts.Expression): string[] {
  let x = value;
  while (ts.isCallExpression(x) || ts.isPropertyAccessExpression(x)) {
    const [on, name] = ts.isCallExpression(x) ? x.arguments : [];
    const text = name && literalText(name);
    if (text) return [text, ...membersOf(on).all];
    x = x.expression;
  }
  return [];
}

const usesByText = oncePer(
  (_: readonly ts.Identifier[]) => new Map<string, ts.Node[]>()
);
/** Every place that reads `mocks.create`, looked up once: many tests ask it. */
function usesOf(mock: ts.Expression, root: ts.Identifier): ts.Node[] {
  const text = mock.getText();
  const known = usesByText(readsOf(root));
  const uses = known.get(text) ?? readUses(text, root);
  known.set(text, uses);
  return uses;
}
function readUses(text: string, root: ts.Identifier): ts.Node[] {
  return readsOf(root).flatMap((id) => {
    let n: ts.Node = id;
    while (
      ts.isPropertyAccessExpression(n.parent) &&
      n.getWidth() < text.length
    )
      n = n.parent;
    return n.getText() === text ? [n] : [];
  });
}
/** Whether a mock stands where the app asks the model. */
function isOfModel(mock: ts.Expression, model: ts.CallExpression): boolean {
  const { members, all } = membersOf(model.expression);
  const wanted = (members.length > 0 ? members : all).slice(0, NAMES);
  const isIt = (names: string[]) =>
    wanted.every((w, i) => w && w.toLowerCase() === names[i]?.toLowerCase());
  const { root, all: own } = membersOf(mock);
  if (isIt(own)) return true;
  if (!root) return false;
  return (
    usesOf(mock, root).some((use) => isIt(namesAround(use))) ||
    (root === mock && historyOf(root).values.some((v) => isIt(spiedOn(v))))
  );
}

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
/** `expect.anything()`, which every question of the app is. */
const IS_ANY = /^expect\.any(?:thing\(\)|\(Object\))$/;
/** Whether it says that nothing asked the mock; the app gives `asked` values. */
function saysNever(
  call: ts.CallExpression,
  { isCount, asked }: { isCount: boolean; asked: number }
): boolean {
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
    (isNot &&
      /^to(?:HaveBeen|Be)CalledWith$/.test(by) &&
      whole.arguments.length === asked &&
      whole.arguments.every((a) => IS_ANY.test(a.getText()))) ||
    (!isNot &&
      /^to(?:HaveBeen|Be)CalledTimes$/.test(by) &&
      numberIn(whole.arguments[0]) === 0)
  );
}

/** In the order of the code, the outer one first. */
const callsIn = oncePer((code: ts.Node) =>
  nodesIn(code, false)
    .filter(ts.isCallExpression)
    .sort((a, b) => a.pos - b.pos || b.end - a.end)
);
/** The calls in a function of the file, for `isQuiet()`; else the call. */
function callsBehind(call: ts.CallExpression): ts.CallExpression[] {
  const { expression: f } = call;
  const d = ts.isIdentifier(f) ? declaredAs(f) : undefined;
  const fn = d && ts.isVariableDeclaration(d) ? d.initializer : d;
  return fn && isFunction(fn) ? callsIn(fn) : [call];
}
/** `afterEach(() => …)`; no real file has more of them. */
const hooksIn = oncePer((sf: ts.SourceFile) =>
  callsOf(sf)
    .filter((c) => c.callee === 'afterEach')
    .map((c) => c.node)
    .slice(0, 100)
);

const CLEARS = /\b(?:clear|reset|restore)AllMocks$/;
/** Whether the test, or a hook after it, says after a call that the model was not
 * asked, and says nothing else of its mock. */
export function isUnasked(call: ts.CallExpression, model: ts.Node): boolean {
  if (!ts.isCallExpression(model)) return false;
  const end = enclosingFunction(call)?.end ?? call.end;
  const last = Math.min(end, call.end + MAX_AFTER);
  const never = new Map<ts.Node, boolean>();
  /** The mocks that are said not to be asked, each once. */
  const quiet = new Map<string, ts.Expression>();
  const sf = call.getSourceFile();
  const after = callsOf(sf).flatMap(({ node: c }) =>
    c.pos >= call.end && c.end <= last ? callsBehind(c) : []
  );
  const hooks = hooksIn(sf).filter(
    ({ parent: { parent: group } }) =>
      group.pos <= call.pos && call.end <= group.end
  );
  const asked = model.arguments.length;
  for (const c of [...after, ...hooks.flatMap(callsIn)]) {
    if (CLEARS.test(c.expression.getText())) break;
    const at = lookedAt(c);
    if (!at || never.has(at.mock)) continue;
    const isNever = saysNever(c, { ...at, asked });
    never.set(at.mock, isNever);
    if (isNever) quiet.set(at.mock.getText(), at.mock);
  }
  return [...quiet.values()].some((mock) => {
    const { root } = membersOf(mock);
    const uses = root ? usesOf(mock, root) : [mock];
    return (
      uses.length <= MAX_USES &&
      uses.every((u) => u.pos < call.end || u.end > end || never.get(u)) &&
      isOfModel(mock, model)
    );
  });
}
