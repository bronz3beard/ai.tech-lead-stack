/**
 * Whether what a test gives comes as far as a call. The code of the app may
 * leave it out: `if (text.trim()) await ask(text)`. For each place that asks for
 * a function on the way, the values there are followed, and a test is no proof
 * of the call when every one of them surely leaves it out. What is not known
 * goes on. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { isFunction } from './callees';
import { usesOf } from './callers';
import { outerOf } from './checks';
import {
  holds,
  NOTHING,
  type Scope,
  UNKNOWN,
  valuesGiven,
} from './given-values';
import type { Sources } from './trace-client';

/** So many ways to one place are told apart, through so many functions, and so
 * many steps are taken for one call: beyond that it is not known. */
const MAX_WAYS = 100;
const MAX_DEPTH = 50;
const MAX_STEPS = 5_000;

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
    const { valueOf, bound } = valuesGiven(sources, (file) => files.has(file));
    let steps = 0;
    let depth = 0;
    let hasLeft = false;
    const known = new Map<Fn, Scope[]>();
    const isCut = () => ++steps > MAX_STEPS;

    /** The values around the body of a function, for each way to it. */
    function waysInto(fn: Fn): Scope[] {
      const before = known.get(fn);
      if (before) return before;
      // What it gets from itself is not known.
      known.set(fn, [NOTHING]);
      if (depth === MAX_DEPTH) return [NOTHING];
      depth += 1;
      const ways = waysByUse(fn);
      depth -= 1;
      const some = ways.length > MAX_WAYS ? [NOTHING] : ways;
      known.set(fn, some);
      return some;
    }
    function waysByUse(fn: Fn): Scope[] {
      const own = usesOf(fn, sources).filter((e) => {
        const { fileName } = e.getSourceFile();
        return files.has(fileName) && (fileName !== check || isRun(e));
      });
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
      if (ts.isIfStatement(p) && n !== p.expression)
        return only(p.expression, n === p.thenStatement);
      return [scope];
    }
    /** The values around a place, for each way that comes to it. */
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
