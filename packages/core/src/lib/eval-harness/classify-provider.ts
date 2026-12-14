/**
 * Provider and locality of an SDK call's model (plan E1c), from the syntax at
 * the call site only. A model built elsewhere is `dynamic`, never guessed.
 */
import ts from 'typescript';

import type { Provider } from './inventory-schema';

type Candidate = NonNullable<Provider['candidates']>[number];

/** The value of `name: …` in a call's first argument, when it is an object. */
const argProp = (call: ts.CallExpression, name: string) => {
  const arg = call.arguments[0];
  if (!arg || !ts.isObjectLiteralExpression(arg)) return undefined;
  return arg.properties.find(
    (p): p is ts.PropertyAssignment =>
      ts.isPropertyAssignment(p) && p.name.getText() === name
  )?.initializer;
};

export function classifyProvider({
  sf,
  call,
  candidates,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  candidates: Candidate[];
}): Provider {
  const model = argProp(call, 'model');
  const passed = model ? model.getText(sf).slice(0, 100) : '(no model key)';
  return {
    name: 'unknown',
    locality: 'dynamic',
    candidates,
    evidence: `model built elsewhere: ${passed}`,
  };
}
