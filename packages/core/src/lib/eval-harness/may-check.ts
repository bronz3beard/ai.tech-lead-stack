/**
 * Whether a function may check what it gets. Only one that surely does not is
 * known to pass bad data on; any other cannot be told. TypeScript AST only,
 * pure.
 */
import ts from 'typescript';

import { unwrap } from './ast';
import { functionBehind } from './callees';
import { globalName, isLog, KEEPS, nameOf } from './checks';
import { declarationOf, namesIn } from './classify-provider';
import { isOfNode } from './import-graph';
import { type Sources, specifierOf } from './trace-client';
import { isName } from './variables';

/** A function with such a name may be a check of its own. */
export const GUARD =
  /^(?:(?:is|has|can)(?=[A-Z_])|assert|check|valid|verif|ensure|guard|parse|decode|expect|coerce|safe|invariant)/i;
/** They save, send, show or look up what they get. */
export const PASSES_ON =
  /^(?:save|store|insert|create|update|upsert|write|put|post|patch|send|json|set|add|push|append|emit|publish|dispatch|enqueue|queue|del|delete|remove|query|exec|execute|run|values|end|render|redirect|reply|respond|resolve|next|done|callback|cb|show|print|log|track|notify|get|find|fetch|load|search|call|request|start)(?![a-z])/;
/** Functions and classes of the language that take data as it is. */
export const OF_LANGUAGE =
  /^(?:fetch|parseInt|parseFloat|is(?:NaN|Finite)|(?:en|de)codeURI(?:Component)?|btoa|atob|alert|set(?:Timeout|Interval|Immediate)|Response|Map|Set|Date|URL|Blob|Promise|Request|FormData|(?:process|Response|Math|Number|Date|crypto|localStorage|sessionStorage|URL)\..*)$/;

const has = (n: ts.Node, names: ReadonlySet<string>): boolean =>
  ts.isIdentifier(n)
    ? names.has(n.text) && !isName(n)
    : (ts.forEachChild(n, (c) => has(c, names)) ?? false);

/** What asks about one of the values, or gives them to a function that may. */
function asks(n: ts.Node, names: ReadonlySet<string>): boolean {
  if (ts.isIfStatement(n) || ts.isSwitchStatement(n))
    return has(n.expression, names);
  if (ts.isConditionalExpression(n)) return has(n.condition, names);
  return (
    (ts.isTypeOfExpression(n) ||
      (ts.isBinaryExpression(n) &&
        /^(?:instanceof|in|&&|\|\||[!=]==?)$/.test(
          n.operatorToken.getText()
        ))) &&
    has(n, names)
  );
}

/** The names in `fn` that hold its parameters, or a part of them. */
function namesOf(fn: ts.FunctionLikeDeclaration): Set<string> {
  const names = new Set(fn.parameters.flatMap((p) => namesIn(p.name)));
  const visit = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const e = unwrap(n.initializer);
      const isPart =
        !ts.isCallExpression(e) ||
        ts.isPropertyAccessExpression(e.expression) ||
        KEEPS.test(globalName(e));
      if (isPart && has(e, names)) namesIn(n.name).forEach((x) => names.add(x));
    }
    ts.forEachChild(n, visit);
  };
  if (fn.body) visit(fn.body);
  return names;
}

function bodyMayCheck(
  fn: ts.FunctionLikeDeclaration,
  sources: Sources,
  steps: number
): boolean {
  if (steps === 0) return true;
  const names = namesOf(fn);
  const todo: ts.Node[] = [fn.body!];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (asks(n, names)) return true;
    const isGiven =
      ts.isCallExpression(n) && n.arguments.some((a) => has(a, names));
    if (isGiven && mayCheck(n as ts.CallExpression, sources, steps - 1))
      return true;
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return false;
}

/** Whether `f` in `f(data)` or `new f(data)` may check its data. */
export function mayCheck(
  call: ts.CallExpression | ts.NewExpression,
  sources: Sources,
  steps = 3
): boolean {
  if (ts.isCallExpression(call) && isLog(call)) return false;
  const f = unwrap(call.expression);
  const own = functionBehind(f, sources);
  if (own) return bodyMayCheck(own, sources, steps);
  const name = nameOf(f);
  let root = f;
  while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
  if (GUARD.test(name) || GUARD.test(root.getText())) return true;
  const from = ts.isIdentifier(root) ? specifierOf(root) : undefined;
  if (from !== undefined && isOfNode(from)) return from.includes('assert');
  const ofLanguage = globalName(call);
  if (OF_LANGUAGE.test(ofLanguage) || KEEPS.test(ofLanguage)) return false;
  // A function of a package, or one that no file here shows.
  const isUnseen =
    f === root && ts.isIdentifier(f) && declarationOf(f) === undefined;
  return isUnseen || !PASSES_ON.test(name);
}
