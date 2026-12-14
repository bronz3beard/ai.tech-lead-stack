/**
 * Provider and locality of an SDK call's model (plan E1c), from the syntax at
 * the call site only. A model built elsewhere is `dynamic`, never guessed.
 */
import ts from 'typescript';

import { callsOf, importsOf } from './ast';
import type { Provider } from './inventory-schema';

type Candidate = NonNullable<Provider['candidates']>[number];

const PACKAGES: Record<string, 'anthropic' | 'google' | 'openai'> = {
  '@ai-sdk/anthropic': 'anthropic',
  '@ai-sdk/google': 'google',
  '@ai-sdk/openai': 'openai',
};
const DEFAULTS = new Set(['anthropic', 'google', 'openai']);
const CREATES = new Set([
  'createAnthropic',
  'createGoogleGenerativeAI',
  'createOpenAI',
]);
const LOCAL_ENV = new Set(['LOCAL_MODEL_ENDPOINT', 'OLLAMA_URL']);

/** Local name → `{ provider, create }` for the provider packages' imports. */
function factoryImports(sf: ts.SourceFile) {
  const out = new Map<string, { provider: string; create: boolean }>();
  for (const ref of importsOf(sf)) {
    const provider = PACKAGES[ref.specifier];
    if (!provider) continue;
    for (const n of ref.named) {
      if (DEFAULTS.has(n.imported) || CREATES.has(n.imported))
        out.set(n.local, { provider, create: CREATES.has(n.imported) });
    }
  }
  return out;
}

const isLocalUrl = (node: ts.Expression): boolean =>
  ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
    /localhost|127\.0\.0\.1/.test(node.text)) ||
  (ts.isPropertyAccessExpression(node) &&
    node.expression.getText() === 'process.env' &&
    LOCAL_ENV.has(node.name.text));

/** The value of `name: …` (or shorthand `name`) in a call's object argument. */
const argProp = (call: ts.CallExpression, name: string) => {
  const arg = call.arguments[0];
  if (!arg || !ts.isObjectLiteralExpression(arg)) return undefined;
  const p = arg.properties.find(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      p.name.getText() === name
  );
  if (!p) return undefined;
  return ts.isPropertyAssignment(p) ? p.initializer : (p.name as ts.Identifier);
};

/** What a `createX({ … })` call makes; only openai looks at `baseURL`. */
function created(provider: string, call: ts.CallExpression): Candidate {
  if (provider !== 'openai')
    return { name: provider as Candidate['name'], locality: 'cloud' };
  const arg = call.arguments[0];
  const baseURL = argProp(call, 'baseURL');
  const allKeysVisible =
    !arg ||
    (ts.isObjectLiteralExpression(arg) &&
      !arg.properties.some(ts.isSpreadAssignment));
  if (!baseURL && allKeysVisible) return { name: 'openai', locality: 'cloud' };
  if (!baseURL) return { name: 'openai-compatible', locality: 'unknown' };
  return {
    name: 'openai-compatible',
    locality: isLocalUrl(baseURL) ? 'local' : 'unknown',
  };
}

/** The model factory an expression stands for, following one `const`. */
function factoryOf(sf: ts.SourceFile, expr: ts.Expression): Candidate | null {
  const imports = factoryImports(sf);
  const createdBy = (call: ts.CallExpression) => {
    const f = ts.isIdentifier(call.expression)
      ? imports.get(call.expression.text)
      : undefined;
    return f?.create ? created(f.provider, call) : null;
  };
  const target = ts.isPropertyAccessExpression(expr) ? expr.expression : expr;
  if (ts.isCallExpression(target)) return createdBy(target);
  if (!ts.isIdentifier(target)) return null;
  const f = imports.get(target.text);
  if (f && !f.create)
    return { name: f.provider as Candidate['name'], locality: 'cloud' };
  let found: Candidate | null = null;
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === target.text &&
      node.initializer &&
      ts.isCallExpression(node.initializer)
    )
      found ??= createdBy(node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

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
  if (model && ts.isCallExpression(model)) {
    const made = factoryOf(sf, model.expression);
    if (made) return { ...made, evidence: model.getText(sf).slice(0, 120) };
  }
  const passed = model ? model.getText(sf).slice(0, 100) : '(no model key)';
  return {
    name: 'unknown',
    locality: 'dynamic',
    candidates,
    evidence: `model built elsewhere: ${passed}`,
  };
}

const literalText = (node: ts.Node | undefined) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : null;

/**
 * The model id written in code at the call: `model: 'id'`, or a string passed
 * to a recognised provider factory (`anthropic('id')`, `createOpenAI(…)('id')`).
 * Anything chosen at run time, or passed to another function, is null.
 */
export function modelIdOf({
  sf,
  call,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
}): string | null {
  const model = argProp(call, 'model');
  if (model && ts.isCallExpression(model))
    return factoryOf(sf, model.expression)
      ? literalText(model.arguments[0])
      : null;
  return literalText(model);
}

/** Sorted by name then locality, without repeats (the schema's order). */
export function sortCandidates(cs: Candidate[]): Candidate[] {
  const byKey = new Map(cs.map((c) => [`${c.name}\u0000${c.locality}`, c]));
  return [...byKey.keys()].sort().map((k) => byKey.get(k)!);
}

/**
 * Every model factory called in a file: `createX(…)` and the default
 * providers (`anthropic('id')`, `google.chat('id')`). Joined over the scanned
 * tree, these are the candidates of a `dynamic` touchpoint.
 */
export function factoriesIn(sf: ts.SourceFile): Candidate[] {
  const imports = factoryImports(sf);
  return sortCandidates(
    callsOf(sf).flatMap(({ node, callee, receiver }) => {
      const f = imports.get(receiver ?? callee);
      if (!f) return [];
      if (f.create) return receiver ? [] : [created(f.provider, node)];
      return [{ name: f.provider as Candidate['name'], locality: 'cloud' }];
    })
  );
}
