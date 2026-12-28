/**
 * Whether what a call sends is cut to a size (LR7), read from its input
 * options: a listed function called there, or a `const` that holds its result.
 * An input that is only cut in part cannot be told. TypeScript AST only, pure.
 */
import ts from 'typescript';

import {
  callsOf,
  enclosingFunction,
  lineOf,
  objectKeys,
  oncePer,
  unwrap,
} from './ast';
import { bindingOf, declaredAs } from './classify-provider';
import type { Touchpoint } from './inventory-schema';
import { findOption, optionAt, valueOf } from './options';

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

/** Whether a file calls a listed function, for whatever input. */
export const limitsInput = oncePer((sf: ts.SourceFile): boolean =>
  callsOf(sf).some((c) => LIMITS.has(c.callee) || COUNTS.has(c.callee))
);

/** Where an SDK takes its input, and the option that sets the context size. */
export interface InputOptions {
  input: readonly string[];
  contextSize?: string;
}

const nameOf = ({ expression: e }: ts.CallExpression) => {
  if (ts.isIdentifier(e)) return e.text;
  return ts.isPropertyAccessExpression(e) ? e.name.text : '';
};
const isLimit = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && LIMITS.has(nameOf(n));
const isCount = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && COUNTS.has(nameOf(n));

/** The first listed call in `given`, or in a `const` of a function that it
 * reads. One in a callback (`map`) cuts each part, not the whole. */
function listedIn(given: ts.Node): ts.CallExpression | undefined {
  const seen = new Set<ts.Node>();
  const todo = [given];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (isLimit(n) || isCount(n)) return n;
    if (seen.has(n) || ts.isFunctionLike(n)) continue;
    seen.add(n);
    const held = ts.isIdentifier(n) && bindingOf(n);
    if (held && enclosingFunction(held)) todo.push(held);
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return undefined;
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

/** `{ role: 'system', … }`: short, like the option `system`. */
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
  ts.isFunctionLike(e) ||
  (ts.isIdentifier(e) && e.text === 'undefined') ||
  [
    ts.SyntaxKind.TrueKeyword,
    ts.SyntaxKind.FalseKeyword,
    ts.SyntaxKind.NullKeyword,
  ].includes(e.kind);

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

/** Made once, outside any function: not from what a call gets. */
const isFixed = (held: ts.Expression) => !enclosingFunction(held);

/** Read with a list, because a chain of `+` can be long. */
function readParts(first: { e: ts.Expression; isFixed?: boolean }): Parts {
  const out: Parts = { isOpen: false };
  const seen = new Set<ts.Node>();
  const todo = [first];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const e = unwrap(next.e);
    if (seen.has(e)) continue;
    seen.add(e);
    const add = (...es: readonly ts.Expression[]) =>
      es.forEach((x) => todo.push({ ...next, e: x }));
    /** `call` is in it, but not as a part that can be told from the rest. */
    const addMixed = (call: ts.CallExpression | undefined) => {
      out.limit ??= call;
      out.isOpen = true;
    };
    if (isLimit(e)) {
      if (next.isFixed) out.isOpen = true;
      else out.limit ??= e;
    } else if (isCount(e) || isWritten(e)) continue;
    else if (ts.isTemplateExpression(e))
      add(...e.templateSpans.map((s) => s.expression));
    else if (ts.isBinaryExpression(e)) add(...operandsOf(e));
    else if (ts.isConditionalExpression(e)) {
      const guard = listedIn(e.condition);
      if (guard) out.limit ??= guard;
      else add(e.whenTrue, e.whenFalse);
    } else if (ts.isArrayLiteralExpression(e))
      e.elements.forEach((x) => add(x));
    else if (ts.isSpreadElement(e)) add(e.expression);
    else if (ts.isObjectLiteralExpression(e)) {
      if (isSystemMessage(e)) continue;
      for (const p of e.properties)
        if (ts.isSpreadAssignment(p)) add(p.expression);
        else if (ts.isShorthandPropertyAssignment(p)) add(p.name);
        else if (
          ts.isPropertyAssignment(p) &&
          !/^(?:role|type)$/.test(nameText(p) ?? '')
        )
          add(p.initializer);
    } else if (ts.isIdentifier(e)) {
      const held = bindingOf(e);
      if (!held) out.isOpen = true;
      else todo.push({ e: held, isFixed: isFixed(held) });
    } else if (ts.isPropertyAccessExpression(e)) {
      if (e.name.text !== 'length')
        add(findOption(e.expression, e.name.text).value ?? e.expression);
    } else if (ts.isElementAccessExpression(e)) add(e.expression);
    else if (ts.isCallExpression(e) && listedIn(e)) {
      const f = unwrap(e.expression);
      const of = ts.isPropertyAccessExpression(f) ? f.expression : null;
      // `JSON` or a package gives the text nothing of its own.
      const isTool =
        of &&
        ts.isIdentifier(of) &&
        declaredAs(of) === undefined &&
        !/^(?:concat|replace(?:All)?)$/.test(nameOf(e));
      if (of && !isTool) add(of);
      for (const a of e.arguments) {
        const listed = listedIn(a);
        if (listed && isCount(listed)) addMixed(listed);
        else add(a);
      }
    } else addMixed(listedIn(e));
  }
  return out;
}

/** Many calls may send the same `const`. */
const heldParts = oncePer((held: ts.Expression) =>
  readParts({ e: held, isFixed: isFixed(held) })
);
function partsOf(given: ts.Expression): Parts {
  const e = unwrap(given);
  const held = ts.isIdentifier(e) && bindingOf(e);
  return held ? heldParts(held) : readParts({ e });
}

const isSystem = (key: string) => /^(?:system|instructions)/.test(key);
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
  arg,
  key,
  inputs,
}: {
  arg: ts.Expression;
  key: string;
  inputs: readonly string[];
}): Parts | null {
  const options = valueOf(arg);
  if (!ts.isObjectLiteralExpression(options)) return null;
  let isReplaced = false;
  for (const p of [...options.properties].reverse()) {
    const name = nameText(p);
    if (ts.isSpreadAssignment(p)) {
      const from = valueOf(p.expression);
      const value = optionAt(from, key);
      if (value) return partsOf(value);
      if (isReplaced) continue;
      if (isLimit(from)) {
        const keys = limitedKeys(from.arguments[0]);
        const isInput = (k: string) => inputs.includes(k) || isSystem(k);
        if (keys.includes(key) || !keys.some(isInput))
          return { limit: from, isOpen: false };
      } else if (!ts.isObjectLiteralExpression(from)) {
        const limit = listedIn(from);
        if (limit) return { limit, isOpen: true };
      }
    } else if (name === key) {
      if (ts.isPropertyAssignment(p)) return partsOf(p.initializer);
      return ts.isShorthandPropertyAssignment(p) ? partsOf(p.name) : null;
    } else if (name && inputs.includes(name)) isReplaced = true;
  }
  return null;
}

/**
 * The SDK's context-size option on the call, or a listed function that cuts
 * what its input options get. A system text is short: a limit on it says
 * nothing about the rest, and it needs none. An output cap is no input budget.
 */
export function contextBudget({
  call,
  input,
  contextSize,
}: InputOptions & {
  call: ts.CallExpression;
}): Touchpoint['safeguardEvidence'][number] | null {
  const sf = call.getSourceFile();
  const arg = call.arguments[0];
  const safeguard = 'context-budget' as const;
  if (contextSize && optionAt(arg, contextSize))
    return { safeguard, form: 'num_ctx', line: lineOf(sf, call) };
  if (!arg || !limitsInput(sf)) return null;
  const inputs = input.filter((key) => !isSystem(key));
  const given = inputs.flatMap((key) => givenFor({ arg, key, inputs }) ?? []);
  const limit = given.find((g) => g.limit)?.limit;
  if (!limit) return null;
  const isPart = given.some((g) => g.isOpen);
  const found = { safeguard, form: nameOf(limit), line: lineOf(sf, limit) };
  return isPart ? { ...found, isPart: true } : found;
}
