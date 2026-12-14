/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { lineOf, objectKeys } from './ast';
import type { Touchpoint } from './inventory-schema';

type Evidence = Touchpoint['safeguardEvidence'][number];

const REPAIR_KEYS = ['experimental_repairText', 'experimental_repairToolCall'];
const RETRY_WRAPPERS = new Set(['pRetry', 'retry', 'withRetry', 'backoff']);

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

export function detectSafeguards({
  sf,
  call,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const keys = objectKeys(call.arguments[0]);
  const repair = REPAIR_KEYS.find((k) => keys.includes(k));
  const retry: Evidence | null = repair
    ? { safeguard: 'retry', form: repair, line: lineOf(sf, call) }
    : retryWrapper(sf, call);
  const evidence = [retry].filter((e): e is Evidence => e !== null);
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: false,
    safeguardEvidence: evidence,
  };
}
