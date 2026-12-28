/**
 * Whether what a call sends is cut to a size (LR7), read from its input
 * options: a listed function called there, or a variable that holds its result.
 * All that is beside it must be written in the code, else it cannot be told.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, lineOf, objectKeys, oncePer, unwrap } from './ast';
import { globalName, isLog, KEEPS, nameOf, outerOf } from './checks';
import { declarationOf, declaredAs } from './classify-provider';
import type { Touchpoint } from './inventory-schema';
import { findOption, optionAt, valueOf } from './options';
import {
  importedFile,
  importedValue,
  isPackage,
  type Sources,
  specifierOf,
} from './trace-client';
import { historyOf, isAssignment, isName, writtenAt } from './variables';

/** They cut what they get. */
const LIMITS = new Set([
  'truncate',
  'truncateToTokens',
  'trimToBudget',
  'fitToContext',
  'capJson',
]);
/** They only count: a limit when a condition uses the number. */
const COUNTS = new Set(['countTokens', 'estimateTokens']);

/** They put more into what they belong to. */
const ADDS =
  /^(?:push|unshift|splice|fill|(?:set|add|append|insert|prepend)(?![a-z]))/;

const calleeOf = oncePer((c: ts.CallExpression) => nameOf(c.expression));
const isLimit = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && LIMITS.has(calleeOf(n));
const isCount = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && COUNTS.has(calleeOf(n));

const listedCalls = oncePer((sf: ts.SourceFile) =>
  callsOf(sf)
    .map((c) => c.node)
    .filter((c) => isLimit(c) || isCount(c))
);
/** Whether a file calls a listed function, for whatever input. */
export const limitsInput = (sf: ts.SourceFile) => listedCalls(sf).length > 0;

/** Where an SDK takes its input, and the option that sets the context size. */
export interface InputOptions {
  input: readonly string[];
  contextSize?: string;
}

/** Every expression with a listed call in it, also through a variable, with that
 * call. One in a callback (`map`) cuts each part, not the whole. */
const cutNodes = oncePer((sf: ts.SourceFile) => {
  const out = new Map<ts.Node, ts.CallExpression>();
  const todo = listedCalls(sf).map((call) => ({ n: call as ts.Node, call }));
  // The list grows while it is read.
  for (const { n, call } of todo)
    for (let x = n; !ts.isStatement(x) && !ts.isFunctionLike(x); x = x.parent) {
      if (out.has(x)) break;
      out.set(x, call);
      const p = x.parent;
      const to = ts.isVariableDeclaration(p)
        ? p.name
        : isAssignment(p) && p.right === x && p.left;
      if (to && ts.isIdentifier(to))
        for (const read of historyOf(to).read) todo.push({ n: read, call });
    }
  return out;
});
/** The listed call in `given`, or in a variable that it reads. */
const listedIn = (given: ts.Node) => cutNodes(given.getSourceFile()).get(given);

/** Whether a condition asks for a size: `n > 100`. */
function isCompared(size: ts.Node): boolean {
  const p = outerOf(size).parent;
  if (ts.isBinaryExpression(p))
    return /^[<>]=?$/.test(p.operatorToken.getText());
  return (
    ts.isVariableDeclaration(p) &&
    ts.isIdentifier(p.name) &&
    historyOf(p.name).read.some(isCompared)
  );
}

/** What the code does with a variable beside sending it. */
interface Fate {
  /** Something is put into it, also under another name or into a part of it. */
  isChanged: boolean;
  /** A function that is not read gets it, and may do so. */
  isGiven: boolean;
  /** A condition counts it. */
  count?: ts.CallExpression;
}
const fateOf = oncePer((reads: readonly ts.Identifier[]): Fate => {
  const out: Fate = { isChanged: false, isGiven: false };
  const todo = reads.map((at) => ({ at: at as ts.Node, isItem: false }));
  const done = new Set<ts.Node>();
  // The list grows while it is read.
  for (const { at, isItem } of todo) {
    if (done.has(at)) continue;
    done.add(at);
    const follow = (name: ts.Node, item: boolean) => {
      if (ts.isIdentifier(name))
        for (const read of historyOf(name).read)
          todo.push({ at: read, isItem: isItem || item });
    };
    let e = outerOf(at);
    while (
      (ts.isPropertyAccessExpression(e.parent) ||
        ts.isElementAccessExpression(e.parent)) &&
      e.parent.expression === e
    )
      e = outerOf(e.parent);
    let p = e.parent;
    if (isAssignment(p) && p.left === e) out.isChanged = true;
    if (ts.isVariableDeclaration(p)) follow(p.name, false);
    if (ts.isForOfStatement(p) && ts.isVariableDeclarationList(p.initializer))
      follow(p.initializer.declarations[0].name, true);
    // `f({ messages })`
    while (
      ts.isPropertyAssignment(p) ||
      ts.isShorthandPropertyAssignment(p) ||
      ts.isObjectLiteralExpression(p)
    )
      p = p.parent;
    if (!ts.isCallExpression(p)) continue;
    const { expression: f, arguments: given } = p;
    if (f === e) {
      if (ADDS.test(nameOf(f))) out.isChanged = true;
      todo.push({ at: p, isItem: true });
      for (const a of given)
        if (ts.isArrowFunction(a) || ts.isFunctionExpression(a))
          a.parameters.forEach((x) => follow(x.name, true));
    } else if (isCount(p)) out.count ??= isCompared(p) ? p : undefined;
    else if (globalName(p) === 'Object.assign' && given[0] === e)
      out.isChanged = true;
    else if (p === e.parent ? !isKnown(p) : isOwn(f)) out.isGiven ||= !isItem;
  }
  return out;
});
/** It changes nothing in what it gets. */
const isKnown = (call: ts.CallExpression) =>
  isLimit(call) || isLog(call) || KEEPS.test(globalName(call));

/** A name of this repository, not of a package or the language. */
function isOwnName(id: ts.Identifier): boolean {
  const from = specifierOf(id);
  if (declaredAs(id) !== undefined) return true;
  return from !== undefined && !isPackage(from);
}
/** A function of this repository: it may add something. */
function isOwn(f: ts.Expression): boolean {
  const e = unwrap(f);
  if (ts.isIdentifier(e)) return isOwnName(e);
  return !ts.isPropertyAccessExpression(e);
}

/** A listed call in the function of this repository that `f` names, or in the
 * file that it comes from: it may cut what the function gives. */
function limitBehind({ e: f, sources }: Pick<Given, 'e' | 'sources'>) {
  if (!ts.isIdentifier(f)) return undefined;
  const own = declaredAs(f);
  const file = own?.getSourceFile() ?? importedFile({ id: f, sources });
  return (
    file &&
    listedCalls(file).find(
      (c) => !own || (c.pos >= own.pos && c.end <= own.end)
    )
  );
}

/** What an input is made of; written texts and numbers are left out. */
interface Parts {
  /** The first part that is cut. */
  limit?: ts.CallExpression;
  /** Something else is in it too, of any length. */
  isOpen: boolean;
}

const nameText = (p: ts.ObjectLiteralElementLike) =>
  p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
    ? p.name.text
    : undefined;

/** `{ role: 'system', … }`: a limit on it says nothing about the rest. */
const isSystemMessage = (o: ts.ObjectLiteralExpression) => {
  const { value } = findOption(o, 'role');
  return (
    !!value &&
    ts.isStringLiteralLike(value) &&
    /^(?:system|developer)$/.test(value.text)
  );
};

const isWritten = (e: ts.Expression) =>
  ts.isLiteralExpression(e) ||
  ts.isPrefixUnaryExpression(e) ||
  (ts.isIdentifier(e) &&
    /^(?:undefined|Boolean|String|Number)$/.test(e.text)) ||
  [
    ts.SyntaxKind.TrueKeyword,
    ts.SyntaxKind.FalseKeyword,
    ts.SyntaxKind.NullKeyword,
  ].includes(e.kind);

/** A callback that puts something of its surroundings into the result. */
function readsOutside(f: ts.Node): boolean {
  const todo = [f];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (ts.isIdentifier(n) && !isName(n)) {
      const at = writtenAt(n);
      if (at ? at.pos < f.pos || at.end > f.end : isOwnName(n)) return true;
    }
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return false;
}

/** The operands that may be a part of the result; none for a number. */
function operandsOf(e: ts.BinaryExpression): ts.Expression[] {
  switch (e.operatorToken.kind) {
    case ts.SyntaxKind.PlusToken:
    case ts.SyntaxKind.QuestionQuestionToken:
    case ts.SyntaxKind.BarBarToken:
      return [e.left, e.right];
    // `a && b` gives `b`, or an `a` that holds nothing.
    case ts.SyntaxKind.AmpersandAmpersandToken:
    case ts.SyntaxKind.CommaToken:
      return [e.right];
    default:
      return [];
  }
}

interface Given {
  e: ts.Expression;
  sources: Sources;
  /** A text: a function that gets it cannot change it. */
  isText: boolean;
  /** A system text: it must be short, but its limit is not that of the input. */
  isSystem: boolean;
}

/** Read with a list, because a chain of `+` can be long. */
function readParts(first: Given): Parts {
  const out: Parts = { isOpen: false };
  const seen = new Set<ts.Node>();
  const todo = [first];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { isSystem } = next;
    const e = unwrap(next.e);
    if (seen.has(e)) continue;
    seen.add(e);
    const add = (x: ts.Expression, more?: Partial<Given>) =>
      void todo.push({ ...next, ...more, e: x });
    const addLimit = (call: ts.CallExpression | undefined) => {
      if (!isSystem) out.limit ??= call;
    };
    /** `call` is in it, but not as a part that can be told from the rest. */
    const addMixed = (call: ts.CallExpression | undefined) => {
      addLimit(call);
      out.isOpen = true;
    };
    if (isLimit(e)) addLimit(e);
    else if (isCount(e) || isWritten(e)) continue;
    else if (ts.isFunctionLike(e)) out.isOpen ||= readsOutside(e);
    else if (ts.isTemplateExpression(e))
      e.templateSpans.forEach((s) => add(s.expression, { isText: true }));
    else if (ts.isBinaryExpression(e)) operandsOf(e).forEach((x) => add(x));
    else if (ts.isConditionalExpression(e)) {
      const guard = listedIn(e.condition);
      if (guard) addLimit(guard);
      else [e.whenTrue, e.whenFalse].forEach((x) => add(x));
    } else if (ts.isArrayLiteralExpression(e))
      e.elements.forEach((x) => add(x));
    else if (ts.isSpreadElement(e)) add(e.expression, { isText: false });
    else if (ts.isObjectLiteralExpression(e)) {
      const own = { isText: true, isSystem: isSystem || isSystemMessage(e) };
      for (const p of e.properties)
        if (ts.isSpreadAssignment(p)) add(p.expression, own);
        else if (ts.isShorthandPropertyAssignment(p)) add(p.name, own);
        else if (
          ts.isPropertyAssignment(p) &&
          !/^(?:role|type)$/.test(nameText(p) ?? '')
        )
          add(p.initializer, own);
    } else if (ts.isIdentifier(e)) {
      const d = declarationOf(e);
      const { read, values } = historyOf(e);
      const from = d === undefined && importedValue({ id: e, ...next });
      const held = d && ts.isIdentifier(d.name) ? values : from ? [from] : [];
      const { isChanged, isGiven, count } = fateOf(read);
      const isList = held.some(
        (v) => ts.isArrayLiteralExpression(v) || ts.isObjectLiteralExpression(v)
      );
      if (count) addMixed(count);
      if (isChanged || (isGiven && (isList || !next.isText)))
        addMixed(undefined);
      if (held.length === 0)
        addMixed(d?.initializer && listedIn(d.initializer));
      held.forEach((v) => add(v));
    } else if (ts.isPropertyAccessExpression(e)) {
      if (e.name.text === 'length') continue;
      const { value, seen: isSeen } = findOption(e.expression, e.name.text);
      add(value ?? e.expression);
      if (value && !isSeen) addMixed(undefined);
    } else if (ts.isElementAccessExpression(e)) add(e.expression);
    else if (ts.isCallExpression(e)) {
      const listed = listedIn(e);
      const f = unwrap(e.expression);
      const from = ts.isPropertyAccessExpression(f) && valueOf(f.expression);
      const of =
        from && ts.isIdentifier(from)
          ? (importedValue({ id: from, ...next }) ?? from)
          : from;
      // `JSON` or a package gives the text nothing of its own.
      const isTool =
        of &&
        ts.isIdentifier(of) &&
        !isOwnName(of) &&
        !/^(?:concat|replace(?:All)?)$/.test(calleeOf(e));
      const isMethod = of && !isTool && !ts.isObjectLiteralExpression(of);
      const isPlain = listed ? isTool || !of : KEEPS.test(globalName(e));
      if (isOwn(f) || !(isMethod || isPlain)) {
        addMixed(listed ?? limitBehind({ ...next, e: f }));
        continue;
      }
      if (isMethod && ts.isPropertyAccessExpression(f)) add(f.expression);
      for (const a of e.arguments) {
        const inside = listedIn(a);
        if (inside && isCount(inside)) addMixed(inside);
        else add(a);
      }
    } else addMixed(listedIn(e));
  }
  return out;
}

/** Many calls may send the same variable. */
const known = oncePer(
  (_: readonly ts.Identifier[]) => new Map<string, Parts>()
);
function partsOf(given: Given): Parts {
  const e = unwrap(given.e);
  if (!ts.isIdentifier(e)) return readParts(given);
  const parts = known(historyOf(e).read);
  const key = `${given.isText} ${given.isSystem}`;
  const found = parts.get(key) ?? readParts(given);
  parts.set(key, found);
  return found;
}

const isSystemKey = (key: string) =>
  /(?:^|\.)(?:system|instructions)/.test(key);
/** The options a limiting function gets: `f({ prompt })`, or one level down in
 * a named argument, `f({ input: { prompt }, model })`. */
const limitedKeys = (arg: ts.Expression | undefined): string[] =>
  !arg || !ts.isObjectLiteralExpression(arg)
    ? []
    : [
        ...objectKeys(arg),
        ...arg.properties.flatMap((p) =>
          ts.isPropertyAssignment(p) ? objectKeys(p.initializer) : []
        ),
      ];

/** What the call gives for one of its `inputs`. The last one wins, also one
 * from a spread; any input after a spread takes the place of what it cut. */
function givenFor({
  options,
  key,
  inputs,
  sources,
}: {
  options: ts.ObjectLiteralExpression;
  key: string;
  inputs: readonly string[];
  sources: Sources;
}): Parts | null {
  const parts = (e: ts.Expression) =>
    partsOf({ e, sources, isText: key !== 'messages', isSystem: false });
  let isReplaced = false;
  for (const p of [...options.properties].reverse()) {
    const name = nameText(p);
    if (ts.isSpreadAssignment(p)) {
      const from = valueOf(p.expression);
      const value = optionAt(from, key);
      if (value) return parts(value);
      if (isReplaced) continue;
      if (isLimit(from)) {
        const keys = limitedKeys(from.arguments[0]);
        const isInput = (k: string) => inputs.includes(k) || isSystemKey(k);
        if (keys.includes(key) || !keys.some(isInput))
          return { limit: from, isOpen: false };
      } else if (!ts.isObjectLiteralExpression(from)) {
        const limit = listedIn(from);
        if (limit) return { limit, isOpen: true };
      }
    } else if (name === key) {
      if (ts.isPropertyAssignment(p)) return parts(p.initializer);
      return ts.isShorthandPropertyAssignment(p) ? parts(p.name) : null;
    } else if (name && inputs.includes(name)) isReplaced = true;
  }
  return null;
}

/** Whether a spread may set one of the `inputs`: it is not written out, or only
 * a condition says that it does. */
function mayGive(spread: ts.Expression, inputs: readonly string[]): boolean {
  const e = valueOf(spread);
  if (isLimit(e)) return false;
  if (ts.isConditionalExpression(e))
    return [e.whenTrue, e.whenFalse].some(
      (x) => mayGive(x, inputs) || gives(x, inputs)
    );
  if (ts.isBinaryExpression(e) && operandsOf(e).length === 1)
    return mayGive(e.right, inputs) || gives(e.right, inputs);
  return (
    !ts.isObjectLiteralExpression(e) ||
    e.properties.some(
      (p) => ts.isSpreadAssignment(p) && mayGive(p.expression, inputs)
    )
  );
}
const gives = (e: ts.Expression, inputs: readonly string[]) =>
  objectKeys(valueOf(e)).some((k) => inputs.includes(k));

/**
 * The SDK's context-size option on the call, or a listed function that cuts
 * what its input options get. The system text needs no limit when it is written
 * in the code; a limit on it says nothing about the rest. An output cap is no
 * input budget.
 */
export function contextBudget({
  call,
  input,
  contextSize,
  sources = new Map(),
}: InputOptions & {
  call: ts.CallExpression;
  /** To read a system text that another file exports. */
  sources?: Sources;
}): Touchpoint['safeguardEvidence'][number] | null {
  const sf = call.getSourceFile();
  const arg = call.arguments[0];
  const safeguard = 'context-budget' as const;
  if (contextSize && optionAt(arg, contextSize))
    return { safeguard, form: 'num_ctx', line: lineOf(sf, call) };
  if (!arg) return null;
  const options = valueOf(arg);
  if (!ts.isObjectLiteralExpression(options)) return null;
  const inputs = input.filter((key) => !isSystemKey(key));
  const given = inputs.flatMap(
    (key) => givenFor({ options, key, inputs, sources }) ?? []
  );
  const limit = given.find((g) => g.limit)?.limit;
  if (!limit) return null;
  const isPart =
    given.some((g) => g.isOpen) ||
    input.filter(isSystemKey).some((key) => {
      const e = optionAt(options, key);
      return (
        !!e && partsOf({ e, sources, isText: true, isSystem: true }).isOpen
      );
    }) ||
    options.properties.some(
      (p) => ts.isSpreadAssignment(p) && mayGive(p.expression, input)
    );
  const found = {
    safeguard,
    form: calleeOf(limit),
    line: lineOf(sf, limit.getSourceFile() === sf ? limit : call),
  };
  return isPart ? { ...found, isPart: true } : found;
}
