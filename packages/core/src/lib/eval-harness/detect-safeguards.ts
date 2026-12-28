/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { lineOf, objectKeys } from './ast';
import { contextBudget, type InputOptions } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import { parseOfResult, RETRY_WRAPPERS } from './result-uses';
import type { Sources } from './trace-client';

type Evidence = Touchpoint['safeguardEvidence'][number];

const REPAIR_KEYS = ['experimental_repairText', 'experimental_repairToolCall'];
const AI_SDK_INPUT: InputOptions = {
  input: ['prompt', 'messages', 'system'],
  contextSize: 'providerOptions.ollama.num_ctx',
};

const calleeName = (call: ts.CallExpression) => {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) ? e.name.text : null;
};

/** (c) The call sits in a callback passed to a retry wrapper. */
function retryWrapper(
  sf: ts.SourceFile,
  call: ts.CallExpression
): Evidence | null {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    if (
      ts.isFunctionLike(n) &&
      ts.isCallExpression(p) &&
      p.arguments.includes(n as ts.Expression)
    ) {
      const name = calleeName(p);
      if (name && RETRY_WRAPPERS.has(name))
        return { safeguard: 'retry', form: name, line: lineOf(sf, p) };
    }
  }
  return null;
}

const isLoop = (n: ts.Node): n is ts.IterationStatement =>
  ts.isForStatement(n) ||
  ts.isForInStatement(n) ||
  ts.isForOfStatement(n) ||
  ts.isWhileStatement(n) ||
  ts.isDoStatement(n);

/**
 * (b) The nearest loop around the call, inside the same function, either has a
 * `try … catch` around the call or parses the call's own result.
 */
function loopRetry(
  sf: ts.SourceFile,
  call: ts.CallExpression
): Evidence | null {
  let tryAround: ts.TryStatement | null = null;
  let loop: ts.IterationStatement | null = null;
  for (let n: ts.Node = call; n.parent && !ts.isFunctionLike(n); n = n.parent) {
    const p = n.parent;
    if (ts.isTryStatement(p) && p.tryBlock === n && p.catchClause)
      tryAround ??= p;
    if (isLoop(p)) {
      loop = p;
      break;
    }
  }
  if (!loop) return null;
  if (tryAround)
    return {
      safeguard: 'retry',
      form: 'loop-try',
      line: lineOf(sf, tryAround),
    };
  const parse = parseOfResult({ scope: loop.statement, call });
  return parse
    ? { safeguard: 'retry', form: 'loop-parse', line: lineOf(sf, parse) }
    : null;
}

export function detectSafeguards({
  sf,
  call,
  options = AI_SDK_INPUT,
  sources,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  options?: InputOptions;
  sources?: Sources;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const keys = objectKeys(call.arguments[0]);
  const repair = REPAIR_KEYS.find((k) => keys.includes(k));
  const retry: Evidence | null = repair
    ? { safeguard: 'retry', form: repair, line: lineOf(sf, call) }
    : (retryWrapper(sf, call) ?? loopRetry(sf, call));
  const evidence = [retry, contextBudget({ call, sources, ...options })].filter(
    (e): e is Evidence => e !== null
  );
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: evidence.some(
      (e) => e.safeguard === 'context-budget' && !e.isPart
    ),
    safeguardEvidence: evidence,
  };
}
