/**
 * Whether what a test gives comes as far as a call. The code of the app may
 * leave before it: `if (!text.trim()) return ''`. For each place that asks for
 * a function on the way, the values there are followed, and a test is no proof
 * of the call when every one of them surely leaves first. What is not known
 * goes on. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { enclosingFunction, oncePer, unwrap } from './ast';
import { functionBehind, isFunction } from './callees';
import { namedAs, placesIn, usesOf } from './callers';
import { outerOf } from './checks';
import { declarationOf } from './classify-provider';
import {
  holds,
  isList,
  NOTHING,
  type Scope,
  UNKNOWN,
  type Value,
  valuesGiven,
} from './given-values';
import { nodesIn } from './goes-round';
import { isUnasked } from './not-asked';
import { isAround } from './sure-uses';
import { namesOf } from './test-files';
import { switchesIn } from './test-switches';
import type { Sources } from './trace-client';
import { writtenAt } from './variables';
import {
  isCheck,
  isGivenBy,
  isRefused,
  plain,
  type Wanted,
  wantedOf,
} from './wanted-answers';

/** So many ways to one place are told apart, through so many functions, and so
 * many steps are taken for one call: beyond that it is not known. */
const MAX_WAYS = 100;
const MAX_DEPTH = 50;
const MAX_STEPS = 5_000;
const FOR_EACH = /^(?:map|flatMap|forEach|filter|some|every|find)$/;

/** `export default ask`, `module.exports = { ask }`: it is only given on. */
function isGivenOn(e: ts.Node): boolean {
  let n = e;
  while (!ts.isStatement(n) && !ts.isFunctionLike(n)) n = n.parent;
  return (
    ts.isExportAssignment(n) || /^(?:module\.)?exports\b/.test(n.getText())
  );
}

type Out = ts.ReturnStatement | ts.ThrowStatement | ts.Expression;
const endsIn = oncePer((fn: ts.FunctionLikeDeclaration): Out[] => {
  const out: Out[] = [];
  const todo: ts.Node[] = [fn.body ?? fn];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isReturnStatement(n) || ts.isThrowStatement(n)) out.push(n);
    if (isCheck(n)) out.push(n as ts.CallExpression);
    ts.forEachChild(n, (c) => {
      if (!ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return out;
});
/** What a function gives without coming to a place in it: it leaves before, or
 * goes another way. */
function outsOf(fn: ts.FunctionLikeDeclaration, place: ts.Node): Out[] {
  let out = endsIn(fn).filter((o) => o.end <= place.pos);
  for (let n = place; n !== fn.body && out.length <= MAX_WAYS; n = n.parent) {
    const { parent: p } = n;
    if (ts.isConditionalExpression(p) && n !== p.condition)
      out.push(n === p.whenTrue ? p.whenFalse : p.whenTrue);
    if (ts.isIfStatement(p) && n !== p.expression)
      out = out.concat(endsIn(fn).filter((o) => o.pos >= n.end));
  }
  return out;
}
/** The objects in what a function gives, as they are written. */
const objectsIn = oncePer((out: Out) =>
  nodesIn(out)
    .filter(ts.isObjectLiteralExpression)
    .map((n) => plain(n.getText()))
);
/** Whether a function gives this object only without coming to a place in it:
 * `if (!text) return c.json({ error: 'no text' }, 400)`. */
export function givesBefore(body: string, place: ts.Node): boolean {
  const fn = enclosingFunction(place);
  const all = fn && isFunction(fn) ? endsIn(fn) : [];
  if (all.length === 0 || all.length > MAX_WAYS) return false;
  const outs = outsOf(fn as ts.FunctionLikeDeclaration, place);
  const gives = (out: Out) => objectsIn(out).includes(body);
  return outs.some(gives) && !all.some((o) => !outs.includes(o) && gives(o));
}
/** `return ask(text)`, `(text) => ask(text)` */
function isGivenBack(call: ts.Node): boolean {
  const { parent: p } = call;
  return isAround(p)
    ? isGivenBack(p)
    : ts.isReturnStatement(p) || isFunction(p);
}

/** `need(text);`, `await need(text);`, `const clean = need(text);` */
const valuesIn = (s: ts.Statement): ts.Expression[] =>
  ts.isVariableStatement(s)
    ? s.declarationList.declarations.flatMap((d) => d.initializer ?? [])
    : ts.isExpressionStatement(s)
      ? [s.expression]
      : [];

export function waysOut(sources: Sources) {
  type Fn = ts.FunctionLikeDeclaration;

  /** `isRun`: a place in the check surely runs. `isUsed`: the check uses the code
   * around a place of the app. */
  return ({
    check,
    files,
    isRun,
    isUsed,
  }: {
    check: string;
    /** The files that the check loads. */
    files: ReadonlySet<string>;
    isRun: (n: ts.Node) => boolean;
    isUsed: (n: ts.Node) => boolean;
  }): ((call: ts.Node) => boolean) => {
    const sf = sources.get(check);
    const set = sf && switchesIn(sf);
    const { functionOf, valueOf, bound } = valuesGiven(sources, {
      isReal: (file) => files.has(file),
      settingOf: (name) => (set?.has(name) ? set.get(name) : UNKNOWN),
    });
    let steps = 0;
    let depth = 0;
    let hasLeft = false;
    /** The call to the model. */
    let model: ts.Node;
    const known = new Map<Fn, Scope[]>();
    const isCut = () => ++steps > MAX_STEPS;

    /** The functions that are being read: none is read again in itself. */
    const open = new Set<Fn>();
    /** Whether a call surely throws: `assertText(text)`. */
    function throwsIn(e: ts.Expression, scope: Scope): boolean {
      const call = unwrap(e);
      const fn = ts.isCallExpression(call) && functionOf(call.expression);
      if (!fn || !fn.body || !ts.isBlock(fn.body)) return false;
      const isLater = ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async;
      if (isLater && !ts.isAwaitExpression(call.parent)) return false;
      if (open.has(fn) || open.size === MAX_DEPTH) return false;
      const given = call.arguments.map((a) => valueOf(a, scope));
      open.add(fn);
      const end = endIn(fn.body.statements, bound({ fn, given, scope }));
      open.delete(fn);
      return end === 'throw';
    }
    /** Whether a statement surely ends the code around it, and how. */
    function endOf(s: ts.Statement, scope: Scope): 'throw' | 'leave' | null {
      if (isCut()) return null;
      if (ts.isThrowStatement(s)) return 'throw';
      if (
        ts.isReturnStatement(s) ||
        ts.isContinueStatement(s) ||
        ts.isBreakStatement(s)
      )
        return 'leave';
      if (ts.isBlock(s)) return endIn(s.statements, scope);
      if (ts.isIfStatement(s)) {
        const is = holds(valueOf(s.expression, scope));
        const then = is === false ? null : endOf(s.thenStatement, scope);
        const other =
          is === true || !s.elseStatement
            ? null
            : endOf(s.elseStatement, scope);
        if (is === undefined) return then && other;
        return is ? then : other;
      }
      return valuesIn(s).some((e) => throwsIn(e, scope)) ? 'throw' : null;
    }
    const endIn = (all: readonly ts.Statement[], scope: Scope) => {
      for (const s of all) {
        const end = endOf(s, scope);
        if (end) return end;
      }
      return null;
    };

    /** What the test says of the answer, for the values of its own call. */
    const said = new Map<Scope, readonly Wanted[]>();
    /** Whether the code comes to a place of the function with these values. */
    const mayCome = (n: ts.Node, fn: Fn, scope: Scope): boolean =>
      n === fn.body ||
      (goOn(n, scope).length > 0 && mayCome(n.parent, fn, scope));
    /** Whether the test may only see what the function gives without coming to
     * `place`: a condition before it is not known. */
    function isOnlyOut(fn: Fn, place: ts.Node, scope: Scope): boolean {
      const wanted = said.get(scope) ?? [];
      const outs = wanted.length > 0 ? outsOf(fn, place) : [];
      if (outs.length === 0 || outs.length > MAX_WAYS) return false;
      const read = (e: ts.Expression | undefined, part?: string): Value => {
        const value = e && valueOf(e, scope, part);
        // `let out = ''; if (isOn) out = await ask(text); return out;`
        const first =
          value === UNKNOWN && ts.isIdentifier(e!)
            ? declarationOf(e)?.initializer
            : undefined;
        return first ? valueOf(first, scope, part) : value;
      };
      const isWanted = (out: Out) =>
        wanted.every((w) => isGivenBy(out, w, read));
      // What comes after the call may give the same.
      const later = endsIn(fn).filter(
        (o) => o.pos >= place.end && !outs.includes(o)
      );
      return (
        later.length <= MAX_WAYS &&
        !later.some(isWanted) &&
        outs.some((out) => isWanted(out) && mayCome(out, fn, scope))
      );
    }

    /** The values around the body of a function, for each way to it. */
    function waysInto(fn: Fn, place: ts.Node): Scope[] {
      const before = known.get(fn);
      if (before) return before;
      // What it gets from itself is not known.
      known.set(fn, [NOTHING]);
      if (depth === MAX_DEPTH) return [NOTHING];
      depth += 1;
      const outer = outerOf(fn);
      const by = outer.parent;
      const isGiven = ts.isCallExpression(by) && by.expression !== outer;
      const ways = isGiven ? waysByItem(by, fn) : waysByUse(fn, place);
      depth -= 1;
      known.set(fn, ways);
      return ways;
    }
    /** What a loop goes over; more than that is not told apart. */
    function itemsOf(
      list: ts.Expression | undefined,
      scope: Scope
    ): readonly Value[] {
      const all = list ? valueOf(list, scope) : UNKNOWN;
      if (!isList(all) || all.items.length > MAX_WAYS) return [UNKNOWN];
      hasLeft ||= all.items.length === 0;
      return all.items;
    }
    /** `texts.map((text) => …)`, `it.each(rows)('…', (text) => …)` */
    function waysByItem(by: ts.CallExpression, fn: Fn): Scope[] {
      const { expression: f } = by;
      const isEach = ts.isCallExpression(f) && namesOf(f).at(-1);
      const list =
        isEach && isEach.text === 'each'
          ? f.arguments[0]
          : ts.isPropertyAccessExpression(f) && FOR_EACH.test(f.name.text)
            ? f.expression
            : undefined;
      return waysTo(by).flatMap((scope) =>
        itemsOf(list, scope).map((item) => {
          const some: readonly Value[] =
            isEach && isList(item) ? item.items : [item];
          // It may get more, such as the place in the list.
          const given = fn.parameters.map((_, i) =>
            i < some.length ? some[i] : UNKNOWN
          );
          return bound({ fn, given, scope });
        })
      );
    }
    /** Where the files that the check loads ask for a function: `ask`,
     * `llm.ask`, and `ask` of `const { ask } = await import('./llm')`. */
    function usesHere(fn: Fn): ts.Expression[] {
      const name = namedAs(fn)?.getText();
      if (!name) return [];
      const isOwn = (e: ts.Expression) => {
        const at = ts.isIdentifier(e) && writtenAt(e);
        const isPart = !!at && ts.isObjectBindingPattern(at);
        return isPart || functionBehind(e, sources) === fn;
      };
      const all = [
        ...usesOf(fn, sources).filter((e) =>
          files.has(e.getSourceFile().fileName)
        ),
        ...[...files].flatMap((f) => {
          const places = placesIn(sources.get(f)!);
          const asked = places.get(`.${name}`) ?? [];
          return [...asked, ...(places.get(name) ?? []).filter(isOwn)];
        }),
      ];
      return [...new Set(all)];
    }
    function waysByUse(fn: Fn, place: ts.Node): Scope[] {
      const own = usesHere(fn).filter(
        (e) =>
          isCut() ||
          (!isGivenOn(e) && (e.getSourceFile().fileName !== check || isRun(e)))
      );
      if (own.length === 0) return isUsed(fn) ? [NOTHING] : [];
      return own.flatMap((use) => {
        if (isCut()) return [NOTHING];
        const e = outerOf(use);
        const { parent: p } = e;
        // `texts.map(ask)`
        if (ts.isCallExpression(p) && p.expression !== e)
          return waysByItem(p, fn);
        const ways = waysTo(e);
        if (!ts.isCallExpression(p)) return ways.length > 0 ? [NOTHING] : [];
        const isOwn = e.getSourceFile().fileName === check;
        return ways.flatMap((scope) => {
          const isOpen = p.arguments.some(ts.isSpreadElement);
          const given = p.arguments.map((a) =>
            isOpen ? UNKNOWN : valueOf(a, scope)
          );
          const inside = bound({ fn, given, scope });
          const wanted = isOwn
            ? wantedOf(p, (a) => valueOf(a, scope))
            : isGivenBack(p) && said.get(scope);
          if (wanted) said.set(inside, wanted);
          const isOut =
            (isOwn && (isRefused(p) || isUnasked(p, model))) ||
            isOnlyOut(fn, place, inside);
          hasLeft ||= isOut;
          return isOut ? [] : [inside];
        });
      });
    }

    /** What the node around `n` says about the values with which `n` runs. */
    function goOn(n: ts.Node, scope: Scope): Scope[] {
      const { parent: p } = n;
      const only = (condition: ts.Expression, wanted: boolean) =>
        holds(valueOf(condition, scope)) === !wanted ? [] : [scope];
      if (ts.isBlock(p) || ts.isCaseOrDefaultClause(p)) {
        const all: readonly ts.Statement[] = p.statements;
        const before = all.slice(0, all.indexOf(n as ts.Statement));
        return endIn(before, scope) ? [] : [scope];
      }
      if (ts.isIfStatement(p) && n !== p.expression)
        return only(p.expression, n === p.thenStatement);
      if (ts.isConditionalExpression(p) && n !== p.condition)
        return only(p.condition, n === p.whenTrue);
      if (ts.isBinaryExpression(p) && n === p.right) {
        const by = p.operatorToken.kind;
        if (by === ts.SyntaxKind.AmpersandAmpersandToken)
          return only(p.left, true);
        if (by === ts.SyntaxKind.BarBarToken) return only(p.left, false);
      }
      if (ts.isForOfStatement(p) && n === p.statement) {
        const [name] = ts.isVariableDeclarationList(p.initializer)
          ? p.initializer.declarations.map((d) => d.name)
          : [];
        return name
          ? itemsOf(p.expression, scope).map(
              (item) => new Map([...scope, [name, item]])
            )
          : [scope];
      }
      return [scope];
    }
    /** The values around a place, for each way to it that does not leave
     * before. */
    function waysTo(n: ts.Node, place = n): Scope[] {
      const { parent: p } = n;
      if (ts.isSourceFile(p)) return [NOTHING];
      if (ts.isFunctionLike(p))
        return isFunction(p) && n === p.body ? waysInto(p, place) : waysTo(p);
      if (isCut()) return [NOTHING];
      const ways = waysTo(p, place).flatMap((scope) => {
        const next = goOn(n, scope);
        hasLeft ||= next.length === 0;
        return next;
      });
      return ways.length > MAX_WAYS ? [NOTHING] : ways;
    }

    return (call) => {
      steps = 0;
      model = call;
      hasLeft = false;
      known.clear();
      said.clear();
      return waysTo(call).length > 0 || !hasLeft;
    };
  };
}
