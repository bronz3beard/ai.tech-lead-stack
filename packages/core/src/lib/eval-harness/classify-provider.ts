/**
 * Provider and locality of an SDK call's model (plan E1c), from the syntax at
 * the call site only. A model built elsewhere is `dynamic`, never guessed.
 */
import ts from 'typescript';

import { callsOf, importsOf, oncePer, unwrap } from './ast';
import type { Provider } from './inventory-schema';

export type Candidate = NonNullable<Provider['candidates']>[number];

const PACKAGES = new Map([
  ['@ai-sdk/anthropic', 'anthropic'],
  ['@ai-sdk/google', 'google'],
  ['@ai-sdk/openai', 'openai'],
]);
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
    const provider = PACKAGES.get(ref.specifier);
    if (!provider) continue;
    for (const n of ref.named) {
      if (DEFAULTS.has(n.imported) || CREATES.has(n.imported))
        out.set(n.local, { provider, create: CREATES.has(n.imported) });
    }
  }
  return out;
}

export const isLocalUrl = (node: ts.Expression): boolean =>
  ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
    /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?![\w.-])/.test(node.text)) ||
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

/** The names a binding (identifier or destructuring pattern) introduces. */
export const namesIn = (name: ts.BindingName): string[] =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((e) =>
        ts.isBindingElement(e) ? namesIn(e.name) : []
      );

/** Declarations a scope node introduces for its own body. */
export function ownDeclarations(n: ts.Node): ts.BindingName[] {
  if (ts.isFunctionLike(n)) {
    const own = ts.isFunctionExpression(n) && n.name ? [n.name] : [];
    return [...own, ...n.parameters.map((p) => p.name)];
  }
  if (ts.isCatchClause(n) && n.variableDeclaration)
    return [n.variableDeclaration.name];
  if (
    (ts.isForStatement(n) ||
      ts.isForInStatement(n) ||
      ts.isForOfStatement(n)) &&
    n.initializer &&
    ts.isVariableDeclarationList(n.initializer)
  )
    return n.initializer.declarations.map((d) => d.name);
  return [];
}

type Declared = ts.VariableDeclaration | ts.FunctionDeclaration | null;
type Declarations = Map<string, Declared>;
const declare = (out: Declarations, d: ts.VariableDeclaration) => {
  for (const name of namesIn(d.name)) if (!out.has(name)) out.set(name, d);
};

/** What the statements of a block or file declare; null for a class. */
const declaredIn = oncePer(
  (scope: ts.Block | ts.SourceFile | ts.ModuleBlock): Declarations => {
    const out: Declarations = new Map();
    for (const st of scope.statements)
      if (ts.isVariableStatement(st))
        st.declarationList.declarations.forEach((d) => declare(out, d));
      else if (
        (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) &&
        st.name &&
        !out.has(st.name.text)
      )
        out.set(st.name.text, ts.isFunctionDeclaration(st) ? st : null);
    return out;
  }
);

/** `var` declarations in blocks nested in `scope` (not in a nested function):
 * `var` is scoped to the whole function. */
const nestedVars = oncePer((scope: ts.Node): Declarations => {
  const out: Declarations = new Map();
  const visit = (node: ts.Node): void => {
    // A function or a class static block scopes its own `var`s.
    if (ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node))
      return;
    if (
      ts.isVariableDeclarationList(node) &&
      (node.flags & ts.NodeFlags.BlockScoped) === 0
    )
      node.declarations.forEach((d) => declare(out, d));
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(scope, visit);
  return out;
});

/**
 * The declaration `id` refers to at its use, nearest enclosing scope first:
 * the `const`/`let`/`var` declaration that binds it (also by destructuring;
 * a `var` in a nested block belongs to its function), or the function;
 * null for a parameter, a catch or loop variable or a class;
 * undefined when no local binding exists (an import or a global).
 */
export function declaredAs(id: ts.Identifier): Declared | undefined {
  for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
    if (ownDeclarations(n).some((b) => namesIn(b).includes(id.text)))
      return null;
    if (!ts.isBlock(n) && !ts.isSourceFile(n) && !ts.isModuleBlock(n)) continue;
    const own = declaredIn(n).get(id.text);
    if (own !== undefined) return own;
    const isFunctionScope =
      ts.isSourceFile(n) || (ts.isBlock(n) && ts.isFunctionLike(n.parent));
    const hoisted = isFunctionScope ? nestedVars(n).get(id.text) : undefined;
    if (hoisted) return hoisted;
  }
  return undefined;
}

/** `declaredAs` for a variable only; null for a function too. */
export function declarationOf(
  id: ts.Identifier
): ts.VariableDeclaration | null | undefined {
  const d = declaredAs(id);
  return d && ts.isFunctionDeclaration(d) ? null : d;
}

/**
 * What `id` refers to: the initializer of a plain `const id = …`; null for
 * any other binding; undefined when no local binding exists.
 */
export function bindingOf(id: ts.Identifier): ts.Expression | null | undefined {
  const d = declarationOf(id);
  if (!d) return d;
  const isConst = (d.parent.flags & ts.NodeFlags.Const) !== 0;
  return isConst && ts.isIdentifier(d.name) ? (d.initializer ?? null) : null;
}

const isNothing = (e: ts.Expression) =>
  e.kind === ts.SyntaxKind.NullKeyword ||
  (ts.isIdentifier(e) && e.text === 'undefined');

/** The one call `e` gives, or nothing: `key ? createX() : null`. Null when it
 * may give another value, which could be a local model. */
function onlyCall(e: ts.Expression): ts.CallExpression | null {
  const x = unwrap(e);
  if (ts.isCallExpression(x)) return x;
  if (!ts.isConditionalExpression(x)) return null;
  const some = [x.whenTrue, x.whenFalse].filter((b) => !isNothing(unwrap(b)));
  return some.length === 1 ? onlyCall(some[0]) : null;
}

/** What a name of another file of the repository stands for. */
type ExportedAs = (id: ts.Identifier) => ts.Node | undefined;

/** The model factory an expression stands for, following one `const`, and with
 * `exportedAs` also into the file that exports it. */
function factoryOf({
  sf,
  expr,
  exportedAs,
  steps = 3,
}: {
  sf: ts.SourceFile;
  expr: ts.Expression;
  exportedAs?: ExportedAs;
  steps?: number;
}): Candidate | null {
  const imports = factoryImports(sf);
  const createdBy = (call: ts.CallExpression) => {
    const f = ts.isIdentifier(call.expression)
      ? imports.get(call.expression.text)
      : undefined;
    return f?.create ? created(f.provider, call) : null;
  };
  const called = unwrap(expr);
  const target = ts.isPropertyAccessExpression(called)
    ? unwrap(called.expression)
    : called;
  if (ts.isCallExpression(target)) return createdBy(target);
  if (!ts.isIdentifier(target)) return null;
  const init = bindingOf(target);
  if (init === undefined) {
    const f = imports.get(target.text);
    if (f && !f.create)
      return { name: f.provider as Candidate['name'], locality: 'cloud' };
    const from = steps > 0 ? exportedAs?.(target) : undefined;
    if (!from || !ts.isExpression(from)) return null;
    return factoryOf({
      sf: from.getSourceFile(),
      expr: onlyCall(from) ?? unwrap(from),
      exportedAs,
      steps: steps - 1,
    });
  }
  const made = init && onlyCall(init);
  return made ? createdBy(made) : null;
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
    const made = factoryOf({ sf, expr: model.expression });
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

export const literalText = (node: ts.Node | undefined) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : null;

/** `e`, or what is written in the `const` that it names. */
function written(e: ts.Expression | undefined): ts.Expression | undefined {
  const init = e && ts.isIdentifier(e) ? bindingOf(e) : null;
  return init ? unwrap(init) : e;
}

/**
 * The model id written in code: `model: 'id'`, or a string passed to a
 * recognised provider factory (`anthropic('id')`, `createOpenAI(…)('id')`), at
 * the call or in a `const` of the same file. The factory may come from another
 * file (`exportedAs`). Anything chosen at run time, or passed to another
 * function, is null.
 */
export function modelIdOf({
  sf,
  call,
  exportedAs,
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  exportedAs?: ExportedAs;
}): string | null {
  const model = written(argProp(call, 'model'));
  if (model && ts.isCallExpression(model))
    return factoryOf({ sf, expr: model.expression, exportedAs })
      ? literalText(written(model.arguments[0]))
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
