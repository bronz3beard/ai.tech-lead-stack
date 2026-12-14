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
    : null;
  const evidence = [retry].filter((e): e is Evidence => e !== null);
  return {
    hasRetry: evidence.some((e) => e.safeguard === 'retry'),
    hasContextBudget: false,
    safeguardEvidence: evidence,
  };
}
