/**
 * What a function does with the result of a call: whether its data is used
 * before a schema checked it. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { declarationOf } from './classify-provider';
import {
  coverOf,
  isError,
  isLog,
  isTested,
  isText,
  outerOf,
  regionsOf,
  SCHEMA_CHECKS,
} from './checks';
import { isFormatParse, resultsIn } from './detect-safeguards';
import { onlyValueOf, readsAfter } from './variables';

/** How far a value is followed back to where it was read. */
const MAX_STEPS = 100;

interface RawUse {
  node: ts.Node;
  /** False when it is only looked at, or given whole to a function that may be
   * a check of its own. */
  isRead: boolean;
}

/** `data.items[0]`, `data.trim()`, `data ?? {}` around `data`; `isPart`: it is
 * not the whole value. */
function carrierOf(value: ts.Node): { e: ts.Node; isPart: boolean } {
  let isPart = false;
  for (let e = outerOf(value); ; e = outerOf(e.parent)) {
    const p = e.parent;
    const isMember =
      (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
      p.expression === e;
    const isMethod = ts.isCallExpression(p) && p.expression === e;
    const isBranch =
      (ts.isConditionalExpression(p) && p.condition !== e) ||
      (ts.isBinaryExpression(p) &&
        (/^(?:\?\?|\|\|)$/.test(p.operatorToken.getText()) ||
          (p.right === e && p.operatorToken.getText() === '&&')));
    isPart ||= isMember;
    if (!isMember && !isMethod && !isBranch && !ts.isAwaitExpression(p))
      return { e, isPart };
  }
}

/** Goes into the text of a log or of an error, or into nothing at all. */
function isShown(value: ts.Node): boolean {
  let e = value;
  while (
    ts.isTemplateSpan(e.parent) ||
    ts.isTemplateExpression(e.parent) ||
    ts.isObjectLiteralExpression(e.parent) ||
    ts.isPropertyAssignment(e.parent) ||
    ts.isShorthandPropertyAssignment(e.parent) ||
    isText(e.parent)
  )
    e = e.parent;
  return isLog(e.parent) || isError(e.parent);
}

/** `data.map((x) => S.parse(x))`: each item may be checked. */
const mayCheck = (e: ts.CallExpression) =>
  e.arguments.some(
    (a) =>
      ts.isFunctionLike(a) && /\.(?:safeP|p)arse(?:Async)?\(/.test(a.getText())
  );

/** Where the data that `JSON.parse(…)` or the like gives is used as it came. */
const rawUses = oncePer((parse: ts.Node): RawUse[] => {
  const out: RawUse[] = [];
  const todo: ts.Node[] = [parse];
  const done = new Set<ts.Node>();
  for (let node = todo.pop(); node; node = todo.pop()) {
    const { e, isPart } = carrierOf(node);
    const p = e.parent;
    const isChecked =
      ts.isCallExpression(p) &&
      p.arguments[0] === e &&
      ts.isPropertyAccessExpression(p.expression) &&
      SCHEMA_CHECKS.has(p.expression.name.text);
    if (done.has(e) || isChecked || isShown(e)) continue;
    done.add(e);
    const reads = readsAfter(e, { mayStartEmpty: true });
    if (reads)
      for (const all of reads.values()) all.forEach((r) => todo.push(r));
    else if (isPart && ts.isExpressionStatement(p) && ts.isCallExpression(e))
      out.push({ node, isRead: true });
    else if (!isTested(e)) {
      const isGiven = ts.isCallExpression(p) && !isPart;
      const isEach = ts.isCallExpression(e) && mayCheck(e);
      out.push({ node, isRead: reads === undefined && !isGiven && !isEach });
    } else if (isPart) out.push({ node, isRead: false });
  }
  return out;
});

/** `S.parse(data.id)`: it says nothing about the rest of the data. */
function isOfPart(check: ts.CallExpression): boolean {
  let isPart = false;
  let x = unwrap(check.arguments[0]);
  for (let steps = 0; steps < MAX_STEPS; steps++) {
    let from: ts.Expression | null = null;
    if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression)) {
      if (isFormatParse(x.expression)) return isPart;
      from = x.expression.expression;
    } else if (
      ts.isPropertyAccessExpression(x) ||
      ts.isElementAccessExpression(x)
    ) {
      isPart = true;
      from = x.expression;
    } else if (ts.isIdentifier(x)) {
      const d = declarationOf(x);
      from = d ? onlyValueOf(d, x.text, { mayStartEmpty: true }) : null;
      isPart ||= !!d && !ts.isIdentifier(d.name);
    }
    if (!from) return false;
    x = unwrap(from);
  }
  return false;
}

/** Where the AI SDK puts an answer that is data already. */
const DATA = new Set(['object', 'output']);

/** The names that `{ output, object: x }` gives to that data. */
const dataNames = (pattern: ts.BindingName) =>
  new Set(
    ts.isObjectBindingPattern(pattern)
      ? pattern.elements
          .filter((e) => DATA.has((e.propertyName ?? e.name).getText()))
          .map((e) => e.name.getText())
      : []
  );

/** The reads of that data: `(await call).output`, `const { object } = …`, or
 * `res.output` of a variable that holds the result. */
const dataReads = oncePer((call: ts.CallExpression): ts.Node[] => {
  const out: ts.Node[] = [];
  const done = new Set<ts.Node>();
  const todo: ts.Node[] = [call];
  for (let node = todo.pop(); node; node = todo.pop()) {
    let e = outerOf(node);
    if (ts.isAwaitExpression(e.parent)) e = outerOf(e.parent);
    if (done.has(e)) continue;
    done.add(e);
    const p = e.parent;
    if (ts.isPropertyAccessExpression(p)) {
      if (DATA.has(p.name.text)) out.push(p);
      continue;
    }
    const isTaken = ts.isVariableDeclaration(p) && !ts.isIdentifier(p.name);
    const names = isTaken ? dataNames(p.name) : null;
    for (const [name, reads] of readsAfter(e, { mayStartEmpty: true }) ?? [])
      if (!names) reads.forEach((r) => todo.push(r));
      else if (names.has(name)) out.push(...reads);
  }
  return out;
});

/** `checked`: no data goes on before it passed a check. `read`: it does.
 * `unsure`: it may. `open`: the result is neither checked nor read as data. */
export function useOfResult({
  scope,
  call,
  isData = false,
}: {
  scope: ts.Node;
  call: ts.CallExpression;
  /** The answer is data already, of any shape: it needs no `JSON.parse`. */
  isData?: boolean;
}): 'checked' | 'unsure' | 'read' | 'open' {
  const { shape, format, returned } = resultsIn(scope);
  const checks = shape.get(call);
  const parses: ts.Node[] = [
    ...(format.get(call) ?? []),
    ...(isData ? dataReads(call) : []),
  ];
  if (!checks) return parses.length > 0 ? 'read' : 'open';
  const cover = coverOf(
    checks.flatMap((check) => {
      const regions = regionsOf(check) ?? [];
      return isOfPart(check)
        ? regions.map((r) => ({ ...r, isSure: false }))
        : regions;
    })
  );
  const uses = parses
    .flatMap(rawUses)
    .map(({ node, isRead }) => ({ isRead, state: cover(node) }));
  if (uses.some((u) => u.isRead && u.state === 'open')) return 'read';
  const isSure =
    uses.every((u) => u.state === 'checked') &&
    (returned.get(call) ?? []).every((r) => cover(r) === 'checked');
  return isSure ? 'checked' : 'unsure';
}
