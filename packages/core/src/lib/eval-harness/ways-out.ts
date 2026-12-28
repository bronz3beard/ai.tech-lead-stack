/**
 * Whether what a test gives comes as far as a call. The code of the app may
 * leave before it: `if (!text.trim()) return ''`. For each place that asks for
 * a function on the way, the values there are followed, and a test is no proof
 * of the call when every one of them surely leaves first. What is not known
 * goes on. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { functionBehind, isFunction } from './callees';
import { namedAs, placesIn, usesOf } from './callers';
import { outerOf } from './checks';
import {
  holds,
  isList,
  NOTHING,
  type Scope,
  UNKNOWN,
  type Value,
  valuesGiven,
} from './given-values';
import { namesOf } from './test-files';
import type { Sources } from './trace-client';
import { writtenAt } from './variables';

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
    const { functionOf, valueOf, bound } = valuesGiven(sources, (file) =>
      files.has(file)
    );
    let steps = 0;
    let depth = 0;
    let hasLeft = false;
    const known = new Map<Fn, Scope[]>();
    const isCut = () => ++steps > MAX_STEPS;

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
      // `assertText(text);`
      const call = ts.isExpressionStatement(s) && s.expression;
      if (!call || !ts.isCallExpression(call)) return null;
      const fn = functionOf(call.expression);
      if (!fn?.body || !ts.isBlock(fn.body)) return null;
      const given = call.arguments.map((a) => valueOf(a, scope));
      const end = endIn(fn.body.statements, bound({ fn, given, scope }));
      return end === 'throw' ? end : null;
    }
    const endIn = (all: readonly ts.Statement[], scope: Scope) => {
      for (const s of all) {
        const end = endOf(s, scope);
        if (end) return end;
      }
      return null;
    };

    /** The values around the body of a function, for each way to it. */
    function waysInto(fn: Fn): Scope[] {
      const before = known.get(fn);
      if (before) return before;
      // What it gets from itself is not known.
      known.set(fn, [NOTHING]);
      if (depth === MAX_DEPTH) return [NOTHING];
      depth += 1;
      const outer = outerOf(fn);
      const by = outer.parent;
      const isGiven = ts.isCallExpression(by) && by.expression !== outer;
      const ways = isGiven ? waysByItem(by, fn) : waysByUse(fn);
      depth -= 1;
      const some = ways.length > MAX_WAYS ? [NOTHING] : ways;
      known.set(fn, some);
      return some;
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
      return waysTo(by).flatMap((scope) => {
        const all = list ? valueOf(list, scope) : UNKNOWN;
        if (!isList(all)) return [scope];
        hasLeft ||= all.items.length === 0;
        return all.items.map((item) => {
          const given: readonly Value[] =
            isEach && isList(item) ? item.items : [item];
          return bound({ fn, given, scope });
        });
      });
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
      return [...new Set(all)].filter(
        (e) =>
          !isGivenOn(e) && (e.getSourceFile().fileName !== check || isRun(e))
      );
    }
    function waysByUse(fn: Fn): Scope[] {
      const own = usesHere(fn);
      if (own.length === 0) return isUsed(fn) ? [NOTHING] : [];
      return own.flatMap((use) => {
        const e = outerOf(use);
        const { parent: p } = e;
        const ways = waysTo(e);
        if (!ts.isCallExpression(p) || p.expression !== e)
          return ways.length > 0 ? [NOTHING] : [];
        return ways.map((scope) => {
          const isOpen = p.arguments.some(ts.isSpreadElement);
          const given = p.arguments.map((a) =>
            isOpen ? UNKNOWN : valueOf(a, scope)
          );
          return bound({ fn, given, scope });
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
        const list = valueOf(p.expression, scope);
        const [name] = ts.isVariableDeclarationList(p.initializer)
          ? p.initializer.declarations.map((d) => d.name)
          : [];
        const items: readonly Value[] = isList(list) ? list.items : [UNKNOWN];
        return name
          ? items.map((item) => new Map([...scope, [name, item]]))
          : [scope];
      }
      return [scope];
    }
    /** The values around a place, for each way to it that does not leave
     * before. */
    function waysTo(n: ts.Node): Scope[] {
      const { parent: p } = n;
      if (ts.isSourceFile(p)) return [NOTHING];
      if (ts.isFunctionLike(p))
        return isFunction(p) && n === p.body ? waysInto(p) : waysTo(p);
      if (isCut()) return [NOTHING];
      const ways = waysTo(p).flatMap((scope) => {
        const next = goOn(n, scope);
        hasLeft ||= next.length === 0;
        return next;
      });
      return ways.length > MAX_WAYS ? [NOTHING] : ways;
    }

    return (call) => {
      steps = 0;
      hasLeft = false;
      known.clear();
      return waysTo(call).length > 0 || !hasLeft || steps > MAX_STEPS;
    };
  };
}
