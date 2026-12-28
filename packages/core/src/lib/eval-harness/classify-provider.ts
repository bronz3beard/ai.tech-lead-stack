/**
 * Provider and locality of an SDK call's model (plan E1c), from the syntax at
 * the call and of the factory that it names. A model built elsewhere is
 * `dynamic`, never guessed.
 */
import ts from 'typescript';

import { callsOf, importsOf, oncePer, requiredBy, unwrap } from './ast';
import { fieldValue } from './class-fields';
import type { Provider } from './inventory-schema';
import { packageNamed } from './package-scripts';
import { modelIdText, sourceText } from './source-text';

export type Candidate = NonNullable<Provider['candidates']>[number];
/** `isUnread`: it has an address, and the code does not tell which. */
export type Made = Candidate & { isUnread?: true };

type Maker = 'anthropic' | 'google' | 'openai' | 'ollama' | 'unknown';
/** The community packages for Ollama are the ones that the documentation of the
 * AI SDK names (`ollama-ai-provider` in that of version 4). */
const PACKAGES = new Map<string, Maker>([
  ['@ai-sdk/anthropic', 'anthropic'],
  ['@ai-sdk/google', 'google'],
  ['@ai-sdk/openai', 'openai'],
  ['ollama-ai-provider', 'ollama'],
  ['ollama-ai-provider-v2', 'ollama'],
  ['ai-sdk-ollama', 'ollama'],
  ['ai-sdk-ollama/browser', 'ollama'],
]);
const DEFAULTS = new Set(['anthropic', 'google', 'openai', 'ollama']);
const CREATES = new Set([
  'createAnthropic',
  'createGoogleGenerativeAI',
  'createOpenAI',
  'createOllama',
]);
/** What makes a factory in any other package. A registry is made of the
 * providers of the project, under names of the project. */
const CREATE = /^create(?!.*Registry)/;
const LOCAL_ENV = new Set(['LOCAL_MODEL_ENDPOINT', 'OLLAMA_URL']);

/** Local name → `{ provider, create }` for the imports of the provider packages,
 * and of all others that are `installed`. */
const factoryImports = oncePer((installed: ReadonlySet<string>) =>
  oncePer((sf: ts.SourceFile) => {
    const out = new Map<string, { provider: Maker; create: boolean }>();
    for (const ref of importsOf(sf)) {
      const provider = PACKAGES.get(ref.specifier);
      const isOther = !provider && installed.has(packageNamed(ref.specifier));
      for (const { imported, local } of ref.named)
        if (isOther)
          out.set(local, {
            provider: 'unknown',
            create: CREATE.test(imported),
          });
        else if (provider && (DEFAULTS.has(imported) || CREATES.has(imported)))
          out.set(local, { provider, create: CREATES.has(imported) });
    }
    return out;
  })
);

/** Whether an address is one of this machine, also when that is only what a
 * setting falls back to. */
export function isLocalUrl(e: ts.Expression): boolean {
  const node = written(e)!;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?![\w.-])/.test(
      node.text
    );
  // `${host}/v1`
  if (ts.isTemplateExpression(node))
    return !node.head.text && isLocalUrl(node.templateSpans[0].expression);
  if (ts.isBinaryExpression(node))
    return (
      isLocalUrl(node.left) ||
      (/^(?:\?\?|\|\|)$/.test(node.operatorToken.getText()) &&
        isLocalUrl(node.right))
    );
  return (
    ts.isPropertyAccessExpression(node) &&
    node.expression.getText() === 'process.env' &&
    LOCAL_ENV.has(node.name.text)
  );
}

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

/** Where a factory's models run when it is given no address. */
const HOME = {
  anthropic: 'cloud',
  google: 'cloud',
  openai: 'cloud',
  ollama: 'local',
  unknown: 'unknown',
} as const;

/** What a `createX({ … })` call makes; anthropic and google are not asked for
 * their `baseURL`. */
function created(
  provider: Maker,
  call: ts.CallExpression,
  exportedAs?: Around['exportedAs']
): Made {
  const arg = call.arguments[0];
  const address = written(argProp(call, 'baseURL'), exportedAs);
  const allKeysVisible =
    !arg ||
    (ts.isObjectLiteralExpression(arg) &&
      !arg.properties.some(ts.isSpreadAssignment));
  // `client` is one of Ollama's own, made with an address.
  const isPlain = !address && allKeysVisible && !argProp(call, 'client');
  if (isPlain || provider === 'anthropic' || provider === 'google')
    return { name: provider, locality: HOME[provider] };
  const isLocal = !!address && isLocalUrl(address);
  const isRead = address ? literalText(address) !== null : allKeysVisible;
  return {
    name: provider === 'openai' ? 'openai-compatible' : provider,
    locality: isLocal ? 'local' : 'unknown',
    ...(!isLocal && !isRead && { isUnread: true }),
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
  if (requiredBy(d)) return;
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
 * undefined when no local binding exists (an import, also one that is written
 * `const a = require('x')`, or a global).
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

const NONE: ReadonlySet<string> = new Set();
/** What is known of the repository around a call. */
interface Around {
  /** What a name of another file of the repository stands for. */
  exportedAs?: (id: ts.Identifier) => ts.Node | undefined;
  /** The packages that are no part of the repository. */
  installed?: ReadonlySet<string>;
}

/** The model factory an expression stands for, following one `const`, and with
 * `exportedAs` also into the file that exports it. */
function factoryOf({
  sf,
  expr,
  exportedAs,
  installed = NONE,
  steps = 3,
}: Around & {
  sf: ts.SourceFile;
  expr: ts.Expression;
  steps?: number;
}): Made | null {
  const imports = factoryImports(installed)(sf);
  const createdBy = (call: ts.CallExpression) => {
    const f = ts.isIdentifier(call.expression)
      ? imports.get(call.expression.text)
      : undefined;
    return f?.create ? created(f.provider, call, exportedAs) : null;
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
    if (f && !f.create) return { name: f.provider, locality: HOME[f.provider] };
    const from = steps > 0 ? exportedAs?.(target) : undefined;
    if (!from || !ts.isExpression(from)) return null;
    return factoryOf({
      sf: from.getSourceFile(),
      expr: onlyCall(from) ?? unwrap(from),
      exportedAs,
      installed,
      steps: steps - 1,
    });
  }
  const made = init && onlyCall(init);
  return made ? createdBy(made) : null;
}

export const literalText = (node: ts.Node | undefined) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : null;

/** `e` without its type, or what is written in the `const` or the class field
 * that it names, with `exportedAs` also in another file. */
export function written(
  e: ts.Expression | undefined,
  exportedAs?: Around['exportedAs'],
  steps = 5
): ts.Expression | undefined {
  const x = e && unwrap(e);
  if (!x || steps === 0) return x;
  let to: ts.Node | null | undefined = null;
  if (ts.isIdentifier(x)) {
    to = bindingOf(x);
    if (to === undefined) to = exportedAs?.(x);
  } else if (
    ts.isPropertyAccessExpression(x) &&
    x.expression.kind === ts.SyntaxKind.ThisKeyword
  )
    to = fieldValue(x);
  return to && ts.isExpression(to) ? written(to, exportedAs, steps - 1) : x;
}

type ModelAt = Around & { sf: ts.SourceFile; call: ts.CallExpression };

/** The factory of the `model` option and the id that it is given, at the call or
 * where the model is written. A function of a package that nothing is known of
 * is a factory only with an id. */
function factoryAt({ call, ...around }: ModelAt) {
  const { exportedAs } = around;
  const model = written(argProp(call, 'model'), exportedAs);
  if (!model || !ts.isCallExpression(model)) return null;
  const sf = model.getSourceFile();
  const made = factoryOf({ ...around, sf, expr: model.expression });
  const id = literalText(written(model.arguments[0], exportedAs));
  return made && (made.name !== 'unknown' || id !== null)
    ? { made, id, model }
    : null;
}

export function classifyProvider({
  candidates,
  ...at
}: ModelAt & { candidates: Candidate[] }): Provider {
  const found = factoryAt(at);
  if (found) {
    const { name, locality } = found.made;
    const evidence = sourceText(found.model.getText(), 120);
    return { name, locality, evidence };
  }
  const model = argProp(at.call, 'model');
  const passed = model ? sourceText(model.getText(), 100) : '(no model key)';
  return {
    name: 'unknown',
    locality: 'dynamic',
    candidates,
    evidence: `model built elsewhere: ${passed}`,
  };
}

/** Whether the model runs at an address that the code does not tell. */
export const isUnreadAddress = (at: ModelAt): boolean =>
  !!factoryAt(at)?.made.isUnread;

/**
 * The model id written in code: `model: 'id'`, or a string passed to a provider
 * factory (`anthropic('id')`, `createOpenAI(…)('id')`), at the call, in a `const`
 * or in a class field. Each may come from another file (`exportedAs`). Anything
 * chosen at run time, passed to another function, or that looks like a secret,
 * is null.
 */
export const modelIdOf = (at: ModelAt): string | null =>
  modelIdText(
    factoryAt(at)?.id ??
      literalText(written(argProp(at.call, 'model'), at.exportedAs))
  );

/** Sorted by name then locality, without repeats (the schema's order). */
export function sortCandidates(cs: Candidate[]): Candidate[] {
  const byKey = new Map(cs.map((c) => [`${c.name}\u0000${c.locality}`, c]));
  return [...byKey.keys()].sort().map((k) => byKey.get(k)!);
}

/**
 * Every known model factory called in a file: `createX(…)` and the default
 * providers (`anthropic('id')`, `google.chat('id')`). Joined over the scanned
 * tree, these are the candidates of a `dynamic` touchpoint.
 */
export function factoriesIn(sf: ts.SourceFile): Candidate[] {
  const imports = factoryImports(NONE)(sf);
  return sortCandidates(
    callsOf(sf).flatMap(({ node, callee, receiver }) => {
      const f = imports.get(receiver ?? callee);
      if (!f) return [];
      if (f.create) {
        if (receiver) return [];
        const { name, locality } = created(f.provider, node);
        return [{ name, locality }];
      }
      return [{ name: f.provider, locality: HOME[f.provider] }];
    })
  );
}
