/**
 * Where the value of a variable goes, by the declaration and not by the name.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer } from './ast';
import { declarationOf, namesIn, ownDeclarations } from './classify-provider';

/** `a.name`, `{ name: … }`, `{ name: x } = …`: a name, not a use of a value. */
export const isName = (n: ts.Node) => {
  const p = n.parent as { name?: ts.Node; propertyName?: ts.Node };
  return (
    !ts.isShorthandPropertyAssignment(n.parent) &&
    (p.name === n || p.propertyName === n)
  );
};

/** `=`, `+=`, `??=` and the like. */
export const isAssignment = (n: ts.Node): n is ts.BinaryExpression =>
  ts.isBinaryExpression(n) &&
  n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
  n.operatorToken.kind <= ts.SyntaxKind.LastAssignment;

/** Whether a variable gets a value here without an `=` of its own:
 * `({ text } = await grow())`, `for (text of all)`. */
export function isPartSet(id: ts.Node): boolean {
  let n: ts.Node = id;
  while (
    ts.isObjectLiteralElement(n.parent) ||
    ts.isObjectLiteralExpression(n.parent) ||
    ts.isArrayLiteralExpression(n.parent) ||
    ts.isSpreadElement(n.parent)
  )
    n = n.parent;
  const p = n.parent;
  return (
    (isAssignment(p) && p.left === n) ||
    (ts.isForOfStatement(p) && p.initializer === n)
  );
}

interface Uses {
  read: ts.Identifier[];
  set: ts.Identifier[];
}

const isScope = (n: ts.Node) =>
  ts.isFunctionLike(n) ||
  ts.isBlock(n) ||
  ts.isModuleBlock(n) ||
  ts.isCatchClause(n) ||
  ts.isIterationStatement(n, false);

/** Where a name is written that declares `id`: of a variable, a parameter or a
 * loop. */
export const writtenAt = oncePer(
  (id: ts.Identifier): ts.BindingName | undefined => {
    const d = declarationOf(id);
    if (d !== null) return d?.name;
    for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
      const own = ownDeclarations(n).find((b) => namesIn(b).includes(id.text));
      if (own) return own;
    }
    return undefined;
  }
);

/** What a parameter is when nothing is given: `x` of `(a = x)` and of
 * `({ a = x })`. */
export function defaultOf(id: ts.Identifier): ts.Expression | undefined {
  const at = writtenAt(id);
  if (!at || !ts.isParameter(at.parent)) return undefined;
  if (ts.isIdentifier(at)) return at.parent.initializer;
  const part = at.elements.find(
    (e) => ts.isBindingElement(e) && e.name.getText() === id.text
  ) as ts.BindingElement | undefined;
  return part?.initializer;
}

/** Where each variable of a file is read, and where it is set again. */
const usesIn = oncePer((sf: ts.SourceFile) => {
  const out = new Map<ts.BindingName, Map<string, Uses>>();
  /** `names`: the uses of each name in the scope around `n`. A list, for code
   * can be nested deeper than the stack allows. */
  const todo = [{ n: sf as ts.Node, names: new Map<string, Uses>() }];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { n, names } = next;
    if (ts.isIdentifier(n) && !isName(n)) {
      let uses = names.get(n.text);
      if (!uses) {
        const at = writtenAt(n);
        const known = (at && out.get(at)) ?? new Map<string, Uses>();
        uses = known.get(n.text) ?? { read: [], set: [] };
        if (at) out.set(at, known.set(n.text, uses));
        names.set(n.text, uses);
      }
      const isSet = isAssignment(n.parent) && n.parent.left === n;
      uses[isSet ? 'set' : 'read'].push(n);
    }
    const inner = isScope(n) ? new Map<string, Uses>() : names;
    ts.forEachChild(n, (c) => void todo.push({ n: c, names: inner }));
  }
  return out;
});

const usesOf = (d: ts.VariableDeclaration, name: string) =>
  usesIn(d.getSourceFile()).get(d.name)?.get(name);

function usesOfBinding(name: ts.Identifier) {
  let at: ts.BindingName | undefined = name;
  while (at && ts.isBindingElement(at.parent)) at = at.parent.parent;
  const all = usesIn(name.getSourceFile());
  if (at && !all.has(at)) at = writtenAt(name);
  return { at, uses: at && all.get(at)?.get(name.text) };
}
/** The reads of the variable that `name` declares or stands for. */
export const readsOf = (name: ts.Identifier): readonly ts.Identifier[] =>
  usesOfBinding(name).uses?.read ?? [];
/** The same, and every value it gets, the first one too. */
export function historyOf(name: ts.Identifier): {
  read: readonly ts.Identifier[];
  values: readonly ts.Expression[];
} {
  const { at, uses } = usesOfBinding(name);
  const { read = [], set = [] } = uses ?? {};
  const first = at && ts.isVariableDeclaration(at.parent) && at.parent;
  return {
    read,
    values: [
      ...(first && first.initializer ? [first.initializer] : []),
      ...set.map((s) => (s.parent as ts.BinaryExpression).right),
    ],
  };
}

/** `null`, `undefined`, `''`, `{}` or `[]`. */
export const isEmpty = (e: ts.Expression) =>
  e.getFullWidth() < 100 &&
  /^(?:null|undefined|''|""|\{\s*\}|\[\s*\])$/.test(e.getText());

/** The one value a variable gets, or null when it gets more or none. With
 * `mayStartEmpty` the start of `let data = null` is not one. */
export function onlyValueOf(
  d: ts.VariableDeclaration,
  name: string,
  { mayStartEmpty }: { mayStartEmpty: boolean }
) {
  if ((d.parent.flags & ts.NodeFlags.Const) !== 0) return d.initializer ?? null;
  const set = usesOf(d, name)?.set ?? [];
  const first =
    d.initializer &&
    !(mayStartEmpty && set.length > 0 && isEmpty(d.initializer))
      ? d.initializer
      : null;
  if (set.length !== (first ? 0 : 1)) return null;
  return first ?? (set[0].parent as ts.BinaryExpression).right;
}

/** The reads of the variables that hold `e` or a part of it, by name; null when
 * one of them gets another value too, undefined when `e` is in none. */
export function readsAfter(
  e: ts.Node,
  options: { mayStartEmpty: boolean }
): ReadonlyMap<string, readonly ts.Identifier[]> | null | undefined {
  const p = e.parent;
  const isSet = isAssignment(p) && p.right === e && ts.isIdentifier(p.left);
  const d = isSet
    ? declarationOf(p.left as ts.Identifier)
    : ts.isVariableDeclaration(p) && p;
  if (!d) return undefined;
  const names = isSet ? [p.left.getText()] : namesIn(d.name);
  if (names.some((name) => !onlyValueOf(d, name, options))) return null;
  return new Map(names.map((name) => [name, usesOf(d, name)?.read ?? []]));
}
