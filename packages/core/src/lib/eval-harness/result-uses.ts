/**
 * What a function does with the answer of a call: followed from the call to
 * each place it ends in. The answer is checked only when a schema check gets it
 * and every other use comes after that check. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer, unwrap } from './ast';
import {
  askedBefore,
  type Cover,
  coverOf,
  globalName,
  isError,
  isLog,
  KEEPS,
  nameOf,
  outerOf,
  regionsOf,
} from './checks';
import { GUARD, mayCheck, PASSES_ON } from './may-check';
import { checkedBy } from './schemas';
import type { Sources } from './trace-client';
import { historyOf, isAssignment, isEmpty } from './variables';

/** They run a function again and give what it gave. */
export const RETRY_WRAPPERS = new Set([
  'pRetry',
  'retry',
  'withRetry',
  'backoff',
]);

/** What a call says about itself, beside its answer. */
const ABOUT = new Set(
  (
    'usage totalUsage finishReason finish_reason stop_reason warnings headers ' +
    'providerMetadata pid status statusText signal stderr exitCode killed connected'
  ).split(' ')
);
/** Where the AI SDK puts an answer that is data already. */
const DATA = new Set(['object', 'output']);
const TOOL =
  /^(?:tool_?calls?|function_?calls?|input|args|arguments|(?:static|dynamic)ToolCalls)$/i;
/** The input of a tool: data already. */
const INPUT = /^(?:input|args)$/;

/** Methods that change a list, and give nothing of it. */
const ADDS = /^(?:push|unshift|add|set|append)$/;
/** Methods that say where something is in a text. */
const FINDS = /^(?:lastIndexOf|indexOf|search)$/;
/** Methods that give what their callback gives. */
const GIVES = /^(?:then|map|flatMap|catch|finally|reduce)$/;
/** Methods that ask their callback a question. */
const ASKS =
  /^(?:filter|find|findLast|findIndex|some|every|sort|toSorted|forEach)$/;
/** A place that holds the answer, or a part of it. */
interface Value {
  at: ts.Node;
  /** The names it was put under: `['a']` for the answer in `{ a: answer }`. */
  keys: readonly string[];
  /** Data, not text: it was parsed, or it needs no parsing. */
  isData: boolean;
  /** The input of a tool; the rest of the answer says nothing about it. */
  isTool: boolean;
  isPart: boolean;
  /** False when something else may be here, or this may not run. */
  isSure: boolean;
  /** After a check that may not have stopped bad data. */
  isMaybe: boolean;
  /** Text that went through a function that may check it. */
  isFiltered?: boolean;
}
/** `asked`: a part is only tested; `typed`: its type is asked for; `kept`: put
 * where it is not followed; `guarded`: given to what may be a check. */
interface Use extends Value {
  how: 'read' | 'given' | 'asked' | 'typed' | 'kept' | 'guarded';
}
interface Check extends Value {
  call: ts.CallExpression;
  /** It runs only when the answer is there, or is of some kind. */
  isAsked: boolean;
}
interface Followed {
  checks: Check[];
  uses: Use[];
  /** The parts of the answer that were read as data, and whether that is sure
   * to be data that nothing checked. */
  hasData: { tool: boolean; text: boolean };
  isFiltered: { tool: boolean; text: boolean };
}

/** How many steps the calls of one file may take together. */
const stepsLeft = oncePer((_: ts.SourceFile) => ({ left: 2_000_000 }));

const isWritten = (e: ts.Node): e is ts.ArrowFunction | ts.FunctionExpression =>
  ts.isArrowFunction(e) || ts.isFunctionExpression(e);

/** Text readers of the language: they give data of any shape. */
const READS_TEXT = /^(?:JSON|Date|URL)\.parse$/;

/** A text, a number, nothing, or what a schema check gave. */
function isHarmless(value: ts.Expression, sources: Sources): boolean {
  const e = unwrap(value);
  return (
    isEmpty(e) ||
    ts.isLiteralExpression(e) ||
    (ts.isCallExpression(e) && checkedBy(e, sources) !== undefined)
  );
}

/** Follows the answer of `call`; null when that takes too long. `cover` says
 * which places come after a check: nothing is followed from there. */
function follow({
  call,
  sources,
  isAnswerData,
  cover,
}: {
  call: ts.CallExpression;
  sources: Sources;
  isAnswerData: boolean;
  cover: (v: Value, at: ts.Node) => Cover;
}): Followed | null {
  const out: Followed = {
    checks: [],
    uses: [],
    hasData: { tool: false, text: false },
    isFiltered: { tool: false, text: false },
  };
  const steps = stepsLeft(call.getSourceFile());
  const done = new Set<ts.Node>();
  const todo: Value[] = [
    {
      at: call,
      keys: [],
      isData: false,
      isTool: false,
      isPart: false,
      isSure: true,
      isMaybe: false,
    },
  ];
  const add = (v: Value) => {
    const part = v.isTool ? 'tool' : 'text';
    if (v.isData) out.hasData[part] = true;
    if (v.isData && v.isFiltered) out.isFiltered[part] = true;
    todo.push(v);
  };
  const use = (v: Value, how: Use['how']) => void out.uses.push({ ...v, how });
  const ask = (v: Value) => {
    if (v.isData && v.isPart) use(v, 'asked');
  };

  const askType = (v: Value) => {
    if (v.isData) use(v, 'typed');
  };

  /** `v.key`; null when that is none of the answer. */
  const partOf = (v: Value, key?: string): Value | null => {
    const [first, ...keys] = v.keys;
    if (first !== undefined) {
      if (key !== undefined && key !== first) return null;
      return { ...v, keys, isSure: v.isSure && key !== undefined };
    }
    if (v.isData) return key === 'length' ? null : { ...v, isPart: true };
    if (key === undefined) return v;
    if (key === 'length' || ABOUT.has(key)) return null;
    return {
      ...v,
      isTool: v.isTool || TOOL.test(key),
      isData: INPUT.test(key) || (isAnswerData && DATA.has(key)),
    };
  };
  /** The reads of a variable that gets `v`. */
  const hold = (name: ts.Identifier, v: Value): void => {
    const { read, values } = historyOf(name);
    const isOnly = values.every((x) => x === v.at || isHarmless(x, sources));
    const home = enclosingFunction(name);
    for (const at of read)
      add({
        ...v,
        at,
        isSure: v.isSure && isOnly && enclosingFunction(at) === home,
      });
  };
  const bind = (name: ts.BindingName, v: Value): void => {
    if (ts.isIdentifier(name)) return hold(name, v);
    name.elements.forEach((e, i) => {
      if (ts.isOmittedExpression(e)) return;
      const key = ts.isArrayBindingPattern(name)
        ? v.keys.length > 0
          ? String(i)
          : undefined
        : (e.propertyName ?? e.name).getText();
      const rest = { ...v, isPart: v.isPart || v.isData };
      const part = e.dotDotDotToken ? rest : partOf(v, key);
      if (part) bind(e.name, part);
    });
  };
  /** What a function gives back goes on when it is written in a call. */
  const giveBack = (v: Value, from: ts.Node): void => {
    const f = enclosingFunction(from);
    const at = f && isWritten(f) ? outerOf(f) : null;
    const p = at?.parent;
    if (!p || !ts.isCallExpression(p)) return use(v, 'read');
    const method = nameOf(p.expression);
    if (p.expression === at || GIVES.test(method) || RETRY_WRAPPERS.has(method))
      return add({ ...v, at: p });
    if (ASKS.test(method)) return ask(v);
    use(v, 'given');
    add({ ...v, at: p, isSure: false });
  };
  /** `v.map(…)`, `v.trim()`. */
  const callMethod = (v: Value, p: ts.CallExpression): void => {
    const method = nameOf(p.expression);
    if (ADDS.test(method) || (FINDS.test(method) && !v.isData)) return;
    const callbacks = p.arguments.map(unwrap).filter(isWritten);
    if (p.arguments.some((f) => GUARD.test(nameOf(f)))) use(v, 'guarded');
    const item = method === 'then' ? v : (partOf(v) ?? v);
    for (const f of callbacks) {
      const parameter = f.parameters[method === 'reduce' ? 1 : 0];
      if (parameter) bind(parameter.name, item);
    }
    const isCallback = GIVES.test(method) || method === 'forEach';
    const isLost = isCallback || ts.isExpressionStatement(outerOf(p).parent);
    if (isLost && callbacks.length > 0) return;
    if (isLost) use(v, 'given');
    add({ ...v, at: p, keys: [], isSure: v.isSure && !isCallback });
  };
  /** `f(v)`. */
  const give = (v: Value, p: ts.CallExpression, e: ts.Node): void => {
    const f = unwrap(p.expression);
    const next = { ...v, at: p };
    // What goes back to the same model call is not used here.
    if (p === call || isLog(p)) return;
    if (checkedBy(p, sources, !v.isData) === e) {
      if (regionsOf(p)) out.checks.push({ ...v, call: p, isAsked: false });
      return;
    }
    const name = globalName(p);
    if (READS_TEXT.test(name)) return add({ ...next, isData: true });
    if (name === 'Array.isArray') return askType(v);
    if (ts.isPropertyAccessExpression(f)) {
      const list = unwrap(f.expression);
      if (
        ADDS.test(nameOf(f)) &&
        ts.isIdentifier(list) &&
        historyOf(list).values.length > 0
      )
        return hold(list, { ...v, keys: [] });
    }
    if (KEEPS.test(name))
      return add({ ...next, isSure: v.isSure && !name.startsWith('Object.') });
    const isAsked = isQuestion(outerOf(p));
    const isGuard = mayCheck(p, sources);
    // `parse(repair(text))`: a text is not used before it is read as data.
    const isLost = ts.isExpressionStatement(outerOf(p).parent);
    if (!v.isData && !isAsked && !isLost && !PASSES_ON.test(nameOf(f)))
      return add({ ...next, isFiltered: v.isFiltered || isGuard });
    use(v, isAsked || isGuard ? 'guarded' : 'given');
    add({ ...next, isSure: false });
  };

  for (let v = todo.pop(); v; v = todo.pop()) {
    if (steps.left-- <= 0) return null;
    const e = outerOf(v.at);
    if (done.has(e)) continue;
    done.add(e);
    const state = cover(v, e);
    if (state === 'checked') continue;
    if (state === 'maybe' || e !== v.at)
      v = { ...v, at: e, isMaybe: v.isMaybe || state === 'maybe' };
    const p = e.parent;
    if (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) {
      if (p.expression !== e) {
        use(v, 'read');
        continue;
      }
      const called = outerOf(p).parent;
      if (ts.isCallExpression(called) && unwrap(called.expression) === p) {
        callMethod(v, called);
        continue;
      }
      const key = ts.isPropertyAccessExpression(p)
        ? p.name.text
        : ts.isLiteralExpression(p.argumentExpression)
          ? p.argumentExpression.text
          : undefined;
      const part = partOf(v, key);
      if (part) add({ ...part, at: p });
      else if (key === 'length' && asksSize(outerOf(p))) use(v, 'guarded');
    } else if (ts.isCallExpression(p)) {
      give(v, p, e);
    } else if (ts.isNewExpression(p)) {
      if (!isError(p)) use(v, mayCheck(p, sources) ? 'guarded' : 'given');
    } else if (
      ts.isAwaitExpression(p) ||
      ts.isSpreadElement(p) ||
      ts.isTemplateSpan(p)
    )
      add({ ...v, at: ts.isTemplateSpan(p) ? p.parent : p });
    else if (ts.isArrayLiteralExpression(p)) {
      const i = p.elements.indexOf(e as ts.Expression);
      const isKnown = !p.elements.slice(0, i + 1).some(ts.isSpreadElement);
      add({ ...v, at: p, keys: isKnown ? [String(i), ...v.keys] : [] });
    } else if (
      ts.isPropertyAssignment(p) ||
      ts.isShorthandPropertyAssignment(p)
    )
      add({ ...v, at: p.parent, keys: [p.name.getText(), ...v.keys] });
    else if (ts.isSpreadAssignment(p)) add({ ...v, at: p.parent });
    else if (ts.isVariableDeclaration(p)) bind(p.name, v);
    else if (ts.isForOfStatement(p) || ts.isForInStatement(p)) {
      const list = p.initializer;
      const item = ts.isForOfStatement(p) && partOf(v);
      if (item && ts.isVariableDeclarationList(list))
        bind(list.declarations[0].name, item);
      else use(v, 'kept');
    } else if (isAssignment(p)) {
      if (p.right !== e) continue;
      if (ts.isIdentifier(p.left)) hold(p.left, v);
      else use(v, 'kept');
      if (!ts.isExpressionStatement(p.parent)) add({ ...v, at: p });
    } else if (
      ts.isReturnStatement(p) ||
      (ts.isArrowFunction(p) && p.body === e)
    )
      giveBack(v, ts.isArrowFunction(p) ? e : p);
    else if (ts.isTypeOfExpression(p) || isInstance(p)) {
      askType(v);
    } else if (isQuestion(e)) ask(v);
    else if (ts.isBinaryExpression(p) || ts.isConditionalExpression(p))
      add({ ...v, at: p });
    else if (
      !ts.isExpressionStatement(p) &&
      !ts.isVoidExpression(p) &&
      !ts.isDeleteExpression(p) &&
      !ts.isThrowStatement(p)
    )
      use(v, 'read');
  }
  for (const check of out.checks) {
    const asked = askedBefore(check.call);
    for (let n = asked.pop(); n && !check.isAsked; n = asked.pop()) {
      check.isAsked = done.has(n) || steps.left-- <= 0;
      ts.forEachChild(n, (c) => void asked.push(c));
    }
  }
  return out;
}

const isInstance = (p: ts.Node) =>
  ts.isBinaryExpression(p) &&
  p.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword;

/** `v.length !== 1536`: which size it has, not whether there is any. */
function asksSize({ parent: p }: ts.Node): boolean {
  return (
    ts.isBinaryExpression(p) &&
    /^[!=]==?$/.test(p.operatorToken.getText()) &&
    ![p.left, p.right].some((e) => /^[01]$/.test(e.getText()))
  );
}

/** `e` is only asked about: `if (e)`, `!e`, `e === x`, `e && …`. */
function isQuestion(e: ts.Node): boolean {
  const p = e.parent;
  if (ts.isPrefixUnaryExpression(p))
    return p.operator === ts.SyntaxKind.ExclamationToken;
  if (ts.isBinaryExpression(p)) {
    const op = p.operatorToken.getText();
    return op === '&&'
      ? p.left === e
      : /^(?:[!=]==?|[<>]=?|in|instanceof)$/.test(op);
  }
  if (ts.isConditionalExpression(p)) return p.condition === e;
  return (
    ts.isIfStatement(p) ||
    ts.isWhileStatement(p) ||
    ts.isDoStatement(p) ||
    ts.isForStatement(p) ||
    ts.isSwitchStatement(p) ||
    (ts.isAwaitExpression(p) && isQuestion(outerOf(p)))
  );
}

/** `checked`: no data goes on before it passed a check. `read`: it does.
 * `unsure`: it may. `open`: the result is neither checked nor read as data. */
export type ResultUse = 'checked' | 'unsure' | 'read' | 'open';

const nothing = (): Cover => 'open';

/** What becomes of one part of the answer. */
function useOf({
  checks,
  uses,
  hasData,
  isFiltered,
}: {
  checks: readonly Check[];
  uses: readonly Use[];
  hasData: boolean;
  isFiltered: boolean;
}): ResultUse {
  if (checks.length === 0) {
    if (isFiltered || uses.some((u) => u.how !== 'read' && u.how !== 'given'))
      return 'unsure';
    return hasData ? 'read' : 'open';
  }
  const [{ call, isPart, isAsked }, other] = checks;
  /** The one check has nothing to do with this use. */
  const isPlain = (u: Use) => {
    if (other || !u.isData || !u.isSure || u.isMaybe) return false;
    if (u.how !== 'read' && u.how !== 'given') return false;
    // A function that gets all of it before the check may give it on to one.
    if (u.at.end <= call.pos) return u.how === 'read' || u.isPart;
    return u.at.pos >= call.end && !isPart && !isAsked;
  };
  if (uses.some(isPlain)) return 'read';
  return uses.every((u) => u.how === 'typed') && checks.some((c) => c.isSure)
    ? 'checked'
    : 'unsure';
}

export function useOfResult({
  call,
  sources,
  isData = false,
}: {
  call: ts.CallExpression;
  sources: Sources;
  /** The answer is data already, of any shape: it needs no `JSON.parse`. */
  isData?: boolean;
}): { use: ResultUse; check: ts.CallExpression | null } {
  const lost = { use: 'unsure' as const, check: null };
  const all = follow({ call, sources, isAnswerData: isData, cover: nothing });
  if (!all) return lost;
  const coverFor = (isTool: boolean) =>
    coverOf(
      all.checks
        .filter((c) => c.isTool === isTool)
        .flatMap((c) =>
          (regionsOf(c.call) ?? []).map((r) => ({
            ...r,
            isSure: r.isSure && c.isSure && !c.isPart,
          }))
        )
    );
  const [text, tool] = [coverFor(false), coverFor(true)];
  const open = follow({
    call,
    sources,
    isAnswerData: isData,
    cover: (v, at) => (v.isTool ? tool : text)(at),
  });
  if (!open) return lost;
  const [ofText, ofTool] = [false, true].map((isTool) =>
    useOf({
      checks: all.checks.filter((c) => c.isTool === isTool),
      uses: open.uses.filter((u) => u.isTool === isTool),
      hasData: all.hasData[isTool ? 'tool' : 'text'],
      isFiltered: all.isFiltered[isTool ? 'tool' : 'text'],
    })
  );
  const order: ResultUse[] = ['read', 'unsure', 'checked', 'open'];
  return {
    use: order.find((u) => ofText === u || ofTool === u) ?? 'open',
    check: firstOf(all.checks),
  };
}

const firstOf = (checks: readonly Check[]) =>
  checks
    .map((c) => c.call)
    .sort((a, b) => a.pos - b.pos)
    .at(0) ?? null;

/** The first schema check of the call's own answer inside `scope`, not inside a
 * nested function. */
export function parseOfResult({
  scope,
  call,
  sources,
}: {
  scope: ts.Node;
  call: ts.CallExpression;
  sources: Sources;
}): ts.CallExpression | null {
  const all = follow({ call, sources, isAnswerData: false, cover: nothing });
  const home = enclosingFunction(call);
  return firstOf(
    (all?.checks ?? []).filter(
      ({ call: c }) =>
        c.pos >= scope.pos &&
        c.end <= scope.end &&
        enclosingFunction(c) === home
    )
  );
}
