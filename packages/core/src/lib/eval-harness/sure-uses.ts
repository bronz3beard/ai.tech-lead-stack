/**
 * What a test or an eval surely runs of the code that it imports. An import that
 * nothing calls proves nothing about the code behind it, nor does a call that a
 * `return`, a skip or a condition above it may leave out. Every form that is not
 * known here counts as one that may leave it out. Syntax only, no file access.
 */
import ts from 'typescript';

import { callsOf, oncePer } from './ast';
import { bindingOf, declaredAs } from './classify-provider';
import { type Around, requestOf, type Route, routesAround } from './routes';
import { isSkip, isTestCall, lastName, namesOf, runsCode } from './test-files';

/** A part of a module that a file uses. */
export interface Use {
  specifier: string;
  /** Its exported name; `*` for all, empty when the module is only loaded. */
  name: string;
  /** What has to be asked for first. */
  around?: Around;
}

/** The names in `root` that stand for a value: not where one is given, nor in a
 * type. */
export function valueNamesIn(root: ts.Node): ts.Identifier[] {
  const out: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isHeritageClause(node)) {
      if (node.token === ts.SyntaxKind.ImplementsKeyword) return;
    } else if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node))
      return;
    if (ts.isIdentifier(node)) {
      const { name, propertyName } = node.parent as {
        name?: ts.Node;
        propertyName?: ts.Node;
      };
      const isGiven = name === node || propertyName === node;
      if (!isGiven || ts.isShorthandPropertyAssignment(node.parent))
        out.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
}
const byName = oncePer((sf: ts.SourceFile) => {
  const out = new Map<string, ts.Identifier[]>();
  for (const id of valueNamesIn(sf)) {
    const all = out.get(id.text);
    if (all) all.push(id);
    else out.set(id.text, [id]);
  }
  return out;
});

/** Where a file uses the variable or the function that is declared so: null for
 * a class, undefined for an import. */
const usesOfName = (
  name: ts.Identifier,
  declared: ReturnType<typeof declaredAs>
) =>
  (byName(name.getSourceFile()).get(name.text) ?? []).filter(
    (id) => declaredAs(id) === declared
  );
/** The same for a parameter or the variable of a loop. */
const usesInside = (scope: ts.Node) => (name: ts.Identifier) =>
  usesOfName(name, null).filter(
    (id) => id.pos >= scope.pos && id.end <= scope.end
  );
export const usesInFile = (name: ts.Identifier) =>
  usesOfName(name, declaredAs(name));

/** `(x)`, `await x`, `x!`, `x as T` */
export const isAround = (n: ts.Node) =>
  ts.isParenthesizedExpression(n) ||
  ts.isAwaitExpression(n) ||
  ts.isNonNullExpression(n) ||
  ts.isAsExpression(n) ||
  ts.isSatisfiesExpression(n);

/** Whether it ends the program without a failure: `process.exit(0)`. */
const isGoodEnd = ({ expression, arguments: [code] }: ts.CallExpression) =>
  /^(?:process\.)?exit$/.test(expression.getText()) &&
  !(code && /^[1-9]/.test(code.getText()));
/** `process.exitCode = 1` */
const FAILS_AT_END = /\bprocess\.exitCode\s*=\s*[1-9]/;

/** Whether what comes after a statement may not run. A branch that only throws
 * or fails is no way out. */
const mayLeave = oncePer((statement: ts.Statement): boolean => {
  if (ts.isThrowStatement(statement)) return true;
  const visit = (node: ts.Node, inside: 'loop' | 'switch' | null): boolean => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false;
    if (ts.isReturnStatement(node))
      return !FAILS_AT_END.test(node.parent.getText());
    if (ts.isContinueStatement(node)) return !!node.label || inside !== 'loop';
    if (ts.isBreakStatement(node)) return !!node.label || inside === null;
    if (ts.isCallExpression(node) && (isSkip(node) || isGoodEnd(node)))
      return true;
    const own = ts.isIterationStatement(node, false)
      ? 'loop'
      : ts.isSwitchStatement(node)
        ? (inside ?? 'switch')
        : inside;
    return ts.forEachChild(node, (n) => visit(n, own)) ?? false;
  };
  return visit(statement, null) || skipsBefore(statement);
});

/** `beforeEach((ctx) => { if (!key) ctx.skip(); })` */
function skipsBefore(statement: ts.Statement): boolean {
  const some = (node: ts.Node): boolean =>
    (ts.isCallExpression(node) && isSkip(node)) ||
    (ts.forEachChild(node, some) ?? false);
  return /^(?:\w+\.)?before(?:Each|All)?\(/.test(statement.getText())
    ? some(statement)
    : false;
}

/** It holds in a pull request, or in a program that is started and not imported. */
const HOLDS =
  /^(?:process\.env\.CI|[^!|]*(?:\bimport\.meta\.(?:url|main|filename)\b|\brequire\.main\b|\bprocess\.argv\[1\])[^!|]*)$/;
const MAY_STOP = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

/** Whether `node` runs whenever `parent` does. */
function runsWith(node: ts.Node, parent: ts.Node): boolean {
  if (ts.isBlock(parent) || ts.isSourceFile(parent))
    return !parent.statements.some((s) => s.end <= node.pos && mayLeave(s));
  if (ts.isIfStatement(parent)) {
    const { expression: asked, thenStatement } = parent;
    const given = ts.isIdentifier(asked) ? bindingOf(asked) : null;
    return (
      node === asked ||
      (node === thenStatement && HOLDS.test((given ?? asked).getText()))
    );
  }
  if (ts.isConditionalExpression(parent)) return node === parent.condition;
  if (ts.isBinaryExpression(parent))
    return node === parent.left || !MAY_STOP.has(parent.operatorToken.kind);
  // What a test gets that is left out: `it.skipIf(!key)('x', slow(() => …))`.
  if (ts.isCallExpression(parent) && node !== parent.expression)
    return runsCode(parent);
  return !ts.isCaseOrDefaultClause(parent) && !ts.isCatchClause(parent);
}

/** They look at a value or replace it, and do not call it. */
const LOOKS_ONLY =
  /^(?:expect|assert|console|vi|vitest|jest|sinon|mock|Object|JSON|String|Boolean|Array)$/;
/** They call it later, or only after a failure. */
const RUNS_LATER = /^(?:on|once|catch|addEventListener|addListener|mock\w*)$/;

/** Of any code, these call the functions that they get at once. */
const AT_ONCE =
  /^(?:map|flatMap|forEach|filter|reduce|find|some|every|then|finally)$/;

/** `expect(ask).rejects.toThrow()` for the `expect(ask)` in it. */
export function chainOf(call: ts.CallExpression): ts.Expression {
  let whole: ts.Expression = call;
  while (
    ts.isPropertyAccessExpression(whole.parent) ||
    (ts.isCallExpression(whole.parent) && whole.parent.expression === whole)
  )
    whole = whole.parent;
  return whole;
}

/** Whether a call surely calls the functions that it gets. */
function callsItsValues(call: ts.CallExpression | ts.NewExpression): boolean {
  if (ts.isNewExpression(call)) return true;
  const names = namesOf(call.expression).map((n) => n.text);
  if (LOOKS_ONLY.test(names[0] ?? '')) {
    // `expect(ask).toThrow()`, `assert.rejects(ask)`, `vi.waitFor(ask)`
    return namesOf(chainOf(call)).some((n) =>
      /throw|reject|resolve|wait|poll|isolate/i.test(n.text)
    );
  }
  return !RUNS_LATER.test(lastName(call)) && runsCode(call);
}

/** The names that a declaration or an assignment gives to a value. */
export const givenIn = (name: ts.Node | undefined): ts.Identifier[] => {
  if (!name) return [];
  if (ts.isIdentifier(name)) return [name];
  if (ts.isShorthandPropertyAssignment(name)) return [name.name];
  if (ts.isPropertyAssignment(name)) return givenIn(name.initializer);
  if (ts.isBindingElement(name)) return givenIn(name.name);
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
    return name.elements.flatMap(givenIn);
  if (ts.isVariableDeclarationList(name))
    return name.declarations.flatMap((d) => givenIn(d.name));
  return ts.isObjectLiteralExpression(name)
    ? name.properties.flatMap(givenIn)
    : [];
};
/** The names of a value that is given in `parent`; null when it is not. */
function namesGiven(e: ts.Node): ts.Identifier[] | null {
  const { parent } = e;
  if (ts.isVariableDeclaration(parent)) return givenIn(parent.name);
  const isAssigned =
    ts.isBinaryExpression(parent) &&
    parent.right === e &&
    parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
  return isAssigned ? givenIn(unwrapped(parent.left)) : null;
}
const isFunction = (e: ts.Node) =>
  ts.isArrowFunction(e) || ts.isFunctionExpression(e);
const unwrapped = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) ? unwrapped(e.expression) : e;

export const textOf = (e: ts.Node | undefined) =>
  e && ts.isStringLiteralLike(e) ? e.text : null;
/** The name before `as`, or the only one. */
export const firstName = (e: ts.ImportOrExportSpecifier | ts.BindingElement) =>
  (e.propertyName ?? e.name).getText();
/** The member that a node asks for: `say` in `chat.say`, `chat['say']` and
 * `const { say } = chat`. */
export function memberAsked(n: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(n)) return n.name.text;
  if (ts.isElementAccessExpression(n)) return textOf(n.argumentExpression);
  return ts.isBindingElement(n) && ts.isObjectBindingPattern(n.parent)
    ? firstName(n)
    : null;
}
interface Part {
  name: string;
  /** Where the file uses it. */
  node: ts.Node;
}
/** The parts of a module that is given to `name`. */
const partsGiven = (
  name: ts.BindingName,
  uses: (name: ts.Identifier) => ts.Node[],
  seen: Set<ts.Node>
): Part[] =>
  ts.isObjectBindingPattern(name)
    ? name.elements.flatMap((e) =>
        givenIn(e)
          .flatMap(uses)
          .map((node) => ({ name: firstName(e), node }))
      )
    : givenIn(name)
        .flatMap(uses)
        .flatMap((n) => partsOf(n, seen));

/** The parts that a file takes of a module that is the value of `e`: `ask` in
 * `(await import('./a')).ask`, in `const { ask } = require('./a')`, in `m.ask()`
 * after `m = await import('./a')` and in `import('./a').then((m) => m.ask())`. */
export function partsOf(e: ts.Node, seen = new Set<ts.Node>()): Part[] {
  const { parent } = e;
  // `a = b; b = a`
  if (seen.has(e)) return [];
  seen.add(e);
  if (isAround(parent)) return partsOf(parent, seen);
  if (ts.isPropertyAccessExpression(parent)) {
    const then =
      parent.name.text === 'then' && ts.isCallExpression(parent.parent)
        ? parent.parent.arguments[0]
        : undefined;
    return then && isFunction(then) && then.parameters[0]
      ? partsGiven(then.parameters[0].name, usesInside(then), seen)
      : [{ name: parent.name.text, node: parent }];
  }
  if (ts.isVariableDeclaration(parent))
    return partsGiven(parent.name, usesInFile, seen);
  const given = namesGiven(e);
  return given
    ? given.flatMap(usesInFile).flatMap((n) => partsOf(n, seen))
    : [{ name: '*', node: e }];
}

/** What the names of an import stand for. */
function partsOfImport({ importClause }: ts.ImportDeclaration): Part[] {
  const used = (local: ts.Identifier, name: string) =>
    usesOfName(local, undefined).map((node) => ({ name, node }));
  const bindings = importClause?.namedBindings;
  return [
    ...(importClause?.name ? used(importClause.name, 'default') : []),
    ...(!bindings
      ? []
      : ts.isNamespaceImport(bindings)
        ? usesOfName(bindings.name, undefined).flatMap((n) => partsOf(n))
        : bindings.elements
            .filter((e) => !e.isTypeOnly)
            .flatMap((e) => used(e.name, firstName(e)))),
  ];
}

/** `import('./a')`, `require('./a')` */
export const loadsModule = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) &&
  (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    node.expression.getText() === 'require');

/** A request, and the call that makes it. */
type Asked = Route & { by: ts.CallExpression };

/** Reads what surely runs. `callsAtOnce` says whether a call surely calls the
 * functions that it gets, `isIdle` whether a loop or a call has nothing to go
 * over, and `runs` whether a node runs whenever the one around it does. */
function reader(
  callsAtOnce: (call: ts.CallExpression | ts.NewExpression) => boolean,
  isIdle: (n: ts.Node) => boolean = () => false,
  runs = runsWith
) {
  const known = new WeakMap<ts.Node, boolean>();
  /** Whether the value of a variable, a function, or the class or the object that
   * a method is in, is surely used. */
  function isCalled(code: ts.Node): boolean {
    const before = known.get(code);
    if (before !== undefined) return before;
    // That a function calls itself is no reason that it runs.
    known.set(code, false);
    let answer: boolean;
    if (ts.isVariableDeclaration(code) || ts.isFunctionDeclaration(code))
      answer = givenIn(code.name).some((n) => usesOfName(n, code).some(isUsed));
    else if (ts.isClassDeclaration(code))
      answer = givenIn(code.name).some((n) => usesOfName(n, null).some(isUsed));
    // `const ask = require('./a').ask`
    else if (ts.isIdentifier(code)) answer = usesInFile(code).some(isUsed);
    else answer = isUsed(code);
    known.set(code, answer);
    return answer;
  }

  /** Whether `node` surely runs when its file is loaded; what is in a test, when
   * the tests run. */
  function isRun(node: ts.Node): boolean {
    if (ts.isSourceFile(node)) return true;
    if (ts.isClassElement(node)) return isCalled(node.parent);
    if (ts.isFunctionLike(node)) return isCalled(node);
    const { parent } = node;
    const isInLoop =
      ts.isIterationStatement(parent, false) && node === parent.statement;
    return runs(node, parent) && !(isInLoop && isIdle(parent)) && isRun(parent);
  }

  /** Whether the value of `e` is surely called, or handed to code that calls it. */
  function isUsed(e: ts.Node): boolean {
    const { parent } = e;
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent))
      return (
        (parent.expression === e || (callsAtOnce(parent) && !isIdle(parent))) &&
        isRun(parent)
      );
    if (ts.isTaggedTemplateExpression(parent) || ts.isJsxElement(parent))
      return isRun(parent);
    if (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent))
      return isRun(parent);
    if (ts.isPropertyAccessExpression(parent))
      return !/^(?:name|length)$/.test(parent.name.text) && isUsed(parent);
    const given = namesGiven(e);
    if (given)
      return (
        isRun(parent) &&
        given.some((name) => isCalled(declaredAs(name) ?? name))
      );
    // `for (const tool of TOOLS) tool.run()`
    if (ts.isForOfStatement(parent) && parent.expression === e)
      return givenIn(parent.initializer)
        .flatMap(usesInside(parent.statement))
        .some(isUsed);
    // The caller gets it.
    if (ts.isReturnStatement(parent) || ts.isArrowFunction(parent))
      return isRun(parent);
    if (ts.isExpressionWithTypeArguments(parent))
      return isCalled(parent.parent.parent);
    const isHeld =
      isAround(parent) ||
      ts.isElementAccessExpression(parent) ||
      ts.isObjectLiteralExpression(parent) ||
      ts.isArrayLiteralExpression(parent) ||
      ts.isObjectLiteralElementLike(parent) ||
      ts.isSpreadElement(parent) ||
      ts.isJsxAttributeLike(parent) ||
      ts.isJsxAttributes(parent) ||
      ts.isJsxExpression(parent);
    return isHeld && isUsed(parent);
  }

  /** The parts of other modules that surely run when the file is loaded. */
  const sureUses = oncePer((sf: ts.SourceFile): Use[] => {
    const out: Use[] = [];
    const add = (from: ts.Expression | undefined, parts: Part[]) => {
      if (!from || !ts.isStringLiteralLike(from)) return;
      const { text: specifier } = from;
      out.push({ specifier, name: '' });
      for (const { name, node } of parts)
        if (isUsed(node))
          out.push({ specifier, name, around: routesAround(node, sf) });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        if (!node.importClause?.isTypeOnly)
          add(node.moduleSpecifier, partsOfImport(node));
      } else if (ts.isExportDeclaration(node)) {
        if (!node.isTypeOnly) add(node.moduleSpecifier, []);
      } else if (loadsModule(node) && isRun(node))
        add(node.arguments[0], partsOf(node));
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
  });

  /** The members that a file surely asks for when it is loaded. */
  const membersAsked = oncePer((sf: ts.SourceFile): Set<string> => {
    const out = new Set<string>();
    const visit = (n: ts.Node): void => {
      const name = memberAsked(n);
      if (name !== null && !out.has(name) && isRun(n)) out.add(name);
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  });

  /** What a file surely asks an app for when it is loaded. */
  const requests = oncePer((sf: ts.SourceFile): Asked[] =>
    callsOf(sf).flatMap(({ node }) => {
      const asked = requestOf(node);
      return asked && isRun(node) ? [{ ...asked, by: node }] : [];
    })
  );

  return { isRun, sureUses, membersAsked, requests };
}
/** For a test or an eval: what it hands to a kit or to a helper runs. */
export const checkReader = (
  isIdle: (n: ts.Node) => boolean,
  /** Whether a test may be skipped in what a statement calls. */
  maySkip: (s: ts.Statement) => boolean
) => {
  const firstSkip = oncePer((code: ts.Block | ts.SourceFile) =>
    code.statements.find(maySkip)
  );
  return reader(callsItsValues, isIdle, (node, parent) => {
    if (!runsWith(node, parent)) return false;
    if (!ts.isBlock(parent) && !ts.isSourceFile(parent)) return true;
    const skip = firstSkip(parent);
    return !skip || node.pos < skip.end;
  });
};
/** For other code: `app.post('/ask', ask)` calls nothing yet. */
export const ofCode = reader(
  (call) => ts.isCallExpression(call) && AT_ONCE.test(lastName(call))
);
/** What may run when a file is started, whatever the conditions around it are. */
export const mayRun = reader(
  (call) =>
    ts.isCallExpression(call) &&
    (AT_ONCE.test(lastName(call)) || isTestCall(call)),
  undefined,
  () => true
);
