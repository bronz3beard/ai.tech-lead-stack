/**
 * Whether what a call sends is cut to a size (LR7), read from its input
 * options: a listed function called there, or a variable that holds its result.
 * All that is beside it must be written in the code, else it cannot be told.
 * TypeScript AST only, pure.
 */
import ts from 'typescript';

import { callsOf, lineOf, objectKeys, oncePer, unwrap } from './ast';
import { functionBehind } from './callees';
import { argumentsFor, itemsBehind } from './callers';
import { globalName, isLog, KEEPS, nameOf, outerOf } from './checks';
import { declarationOf, declaredAs } from './classify-provider';
import {
  asksHere,
  type Bound,
  boundBy,
  callMayCut,
  cutsHere,
  givesBack,
  isPlainNew,
  mayChoose,
  mayCut,
  mayRefuse,
} from './hand-cuts';
import type { Touchpoint } from './inventory-schema';
import { guardOf } from './length-guards';
import { findOption, isChanged, optionAt, valueOf } from './options';
import { isSureCut, KEEPS_SHORT } from './sure-cuts';
import {
  importedFile,
  importedValue,
  isPackage,
  type Sources,
  specifierOf,
} from './trace-client';
import {
  historyOf,
  isAssignment,
  isName,
  isPartSet,
  writtenAt,
} from './variables';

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

/** What the code does with a variable beside sending it. */
interface Fate {
  /** Something is put into it, also under another name or into a part of it. */
  isChanged: boolean;
  /** A function that is not read gets it, and may do so. */
  isGiven: boolean;
  /** Such a function, when nothing uses what it gives. */
  changers: ts.CallExpression[];
  /** Listed counts of it that a condition asks for. */
  counts: { call: ts.CallExpression; by: Bound }[];
  /** A condition asks for its size in another way, or it is cut in place. */
  doubt?: ts.Node;
  /** What is put into it, and where. */
  added: ts.Expression[];
  /** The functions that get it, or only its size. */
  given: { call: ts.CallExpression; isSize: boolean }[];
}
const fateOf = oncePer((reads: readonly ts.Node[]): Fate => {
  const out: Fate = {
    isChanged: false,
    isGiven: false,
    changers: [],
    counts: [],
    added: [],
    given: [],
  };
  /** `isResult`: what a function made of it. */
  const todo = reads.map((at) => ({ at, isItem: false, isResult: false }));
  const done = new Set<ts.Node>();
  // The list grows while it is read.
  for (const { at, isItem, isResult } of todo) {
    if (done.has(at)) continue;
    done.add(at);
    const follow = (name: ts.Node, item: boolean) => {
      if (ts.isIdentifier(name))
        for (const read of historyOf(name).read)
          todo.push({ at: read, isItem: isItem || item, isResult });
    };
    let e = outerOf(at);
    while (
      (ts.isPropertyAccessExpression(e.parent) ||
        ts.isElementAccessExpression(e.parent)) &&
      e.parent.expression === e
    )
      e = outerOf(e.parent);
    const isSize = ts.isPropertyAccessExpression(e)
      ? /^(?:length|size|byteLength)$/.test(e.name.text)
      : ts.isCallExpression(e) && e === at;
    if (isSize && !out.doubt && (isAssignment(e.parent) || boundBy(e)))
      out.doubt = e;
    out.isChanged ||= isPartSet(e);
    let p = e.parent;
    if (isResult) {
      if (ts.isAwaitExpression(p)) p = outerOf(p).parent;
      if (ts.isVariableDeclaration(p)) follow(p.name, true);
      continue;
    }
    if (isAssignment(p) && p.left === e) {
      out.isChanged = true;
      out.added.push(p.right);
    }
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
      if (ADDS.test(nameOf(f))) {
        out.isChanged = true;
        out.added.push(...given);
        if (nameOf(f) === 'splice') out.doubt ??= p;
      }
      todo.push({ at: p, isItem: true, isResult });
      for (const a of given)
        if (ts.isArrowFunction(a) || ts.isFunctionExpression(a))
          a.parameters.forEach((x) => follow(x.name, true));
      continue;
    }
    if (isCount(p)) {
      const by = boundBy(p);
      if (by) out.counts.push({ call: p, by });
      continue;
    }
    if (!isItem) out.given.push({ call: p, isSize });
    if (p === e.parent) todo.push({ at: p, isItem: true, isResult: true });
    if (globalName(p) === 'Object.assign' && given[0] === e) {
      out.isChanged = true;
      out.added.push(...given.slice(1));
    } else if (p === e.parent ? !isKnown(p) : isOwn(f)) {
      out.isGiven ||= !isItem;
      if (!isItem && ts.isExpressionStatement(outerOf(p).parent))
        out.changers.push(p);
    }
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
  /** What cuts the first part that is short, or lets only a short one pass. */
  limit?: ts.CallExpression | ts.IfStatement;
  /** Something else is in it too, of any length. */
  isOpen: boolean;
  /** What may keep it small, but is no listed function; two are enough. */
  doubts: ts.Node[];
  /** It is not the same for every call: a condition stands before some. */
  isHere?: boolean;
}
/** The answer that a loop sends again is raw. */
const doubtOf = ({ doubts }: Parts, sent: ts.CallExpression) =>
  doubts.find((d) => d !== sent);

/** The loop, or the callback of a `forEach`, around a change of what `home`
 * declares: it may stop early, or go over a part only. */
function loopAround(n: ts.Node, home: ts.Node | undefined) {
  let loop: ts.Node | undefined;
  for (let x = n; x.parent; x = x.parent) {
    if (home && home.pos >= x.pos && home.end <= x.end) break;
    const isEach =
      ts.isCallExpression(x) && /^(?:forEach|map)$/.test(nameOf(x.expression));
    if (ts.isIterationStatement(x, false) || isEach) loop = x;
    else if (ts.isFunctionLike(x) && !ts.isCallExpression(x.parent)) break;
  }
  return loop;
}

/** Whether an `if` that leaves the function stands before the call. */
const isBefore = (by: Bound, call: ts.CallExpression) =>
  by !== 'unclear' &&
  by.end <= call.pos &&
  by.parent.pos <= call.pos &&
  by.parent.end >= call.end;

/** `this.messages`: every place in the class that names it. */
const fieldsOf = oncePer((owner: ts.Node) => {
  const out = new Map<string, ts.Node[]>();
  const todo = [owner];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (
      ts.isPropertyAccessExpression(n) &&
      n.expression.kind === ts.SyntaxKind.ThisKeyword
    ) {
      const known = out.get(n.name.text);
      if (known) known.push(n);
      else out.set(n.name.text, [n]);
    }
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return out;
});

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
  /** A method or a function made something of it, which may be longer. */
  isMade?: boolean;
  /** How many functions more are followed to the ones that call them. */
  callers?: number;
}

/** How many parts are read for the calls of one file together. */
const partsLeft = oncePer((_: ts.SourceFile) => ({ left: 300_000 }));

/** Read with a list, because a chain of `+` can be long. */
function readParts(first: Given, sent: ts.CallExpression): Parts {
  const out: Parts = { isOpen: false, doubts: [] };
  const seen = new Set<ts.Node>();
  /** The variables that were read, by their places. */
  const held = new Map<readonly ts.Node[], Set<string>>();
  const todo = [first];
  const steps = partsLeft(sent.getSourceFile());
  for (let next = todo.pop(); next; next = todo.pop()) {
    if (steps.left-- <= 0) return { isOpen: true, doubts: [next.e] };
    const { isSystem } = next;
    const e = unwrap(next.e);
    if (seen.has(e)) continue;
    seen.add(e);
    const add = (x: ts.Expression, more?: Partial<Given>) =>
      void todo.push({ ...next, ...more, e: x });
    const addLimit = (call: ts.CallExpression | undefined) => {
      if (isSystem || !call) return;
      out.limit ??= call;
      if (isLimit(call) && !isSureCut(call, next.sources)) out.isOpen = true;
    };
    /** `call` is in it, but not as a part that can be told from the rest. */
    const addMixed = (call: ts.CallExpression | undefined) => {
      addLimit(call);
      out.isOpen = true;
    };
    const addDoubt = (n: ts.Node) => {
      if (!isSystem && out.doubts.length < 2 && !out.doubts.includes(n))
        out.doubts.push(n);
    };
    /** Whether a variable or a field was read before, in the same way. */
    const isRead = (places: readonly ts.Node[]) => {
      const ways = held.get(places) ?? new Set();
      held.set(places, ways);
      const way = `${next.isText} ${isSystem} ${next.isMade}`;
      return ways.has(way) || !ways.add(way);
    };
    /** What it holds: what it gets, and all that is done with it. */
    const addHeld = (
      values: readonly ts.Expression[],
      { fate, home }: { fate: Fate; home?: ts.Node }
    ) => {
      values.forEach((v) => add(v));
      fate.added.forEach((v) => add(v, { isText: false }));
      if (fate.doubt) addDoubt(fate.doubt);
      const loops = [...values, ...fate.added].map((v) => loopAround(v, home));
      for (const loop of new Set(loops))
        if (loop && cutsHere(loop)) addDoubt(loop);
      const { sources } = next;
      const changer = fate.changers.find((c) => callMayCut(c, sources));
      if (changer && !next.isText) addDoubt(changer);
      const refusal = fate.given.find((g) =>
        mayRefuse({ ...g, sent, sources })
      );
      if (refusal) addDoubt(refusal.call);
    };
    /** What a loop, or the callers of the function, give a parameter. */
    const addArguments = (id: ts.Identifier) => {
      const items = itemsBehind(id);
      if (items) return add(items, { isText: true });
      const doubt = doubtInCallers(id, next);
      if (doubt) addDoubt(doubt);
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
      if (asksHere(e.condition) || mayChoose(e, next.sources)) addDoubt(e);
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
      if (isRead(read)) continue;
      const from = d === undefined && importedValue({ id: e, ...next });
      const gets = d && ts.isIdentifier(d.name) ? values : from ? [from] : [];
      const fate = fateOf(read);
      const { isChanged, isGiven, counts } = fate;
      const [count] = counts;
      if (count) out.isHere = true;
      const guard =
        next.isMade || isChanged
          ? undefined
          : guardOf({ id: e, sent, sources: next.sources });
      if (guard) {
        out.isHere = true;
        if (!isSystem) out.limit ??= guard;
        continue;
      }
      const isOne = values.length === (d?.initializer ? 1 : 0);
      const whole = counts.find((c) => isBefore(c.by, sent));
      if (whole && isOne && !isChanged && (next.isText || !isGiven)) {
        addLimit(whole.call);
        continue;
      }
      const isList = gets.some(
        (v) => ts.isArrayLiteralExpression(v) || ts.isObjectLiteralExpression(v)
      );
      if (count) addMixed(count.call);
      if (isChanged || (isGiven && (isList || !next.isText)))
        addMixed(undefined);
      if (gets.length === 0) {
        addMixed(d?.initializer && listedIn(d.initializer));
        if (d?.initializer) add(d.initializer);
        // An import that no file here shows.
        else if (d === undefined && specifierOf(e) !== undefined) addDoubt(e);
        if (d === null) addArguments(e);
      }
      addHeld(gets, { fate, home: writtenAt(e) });
    } else if (
      ts.isPropertyAccessExpression(e) &&
      e.expression.kind === ts.SyntaxKind.ThisKeyword
    ) {
      out.isOpen = true;
      let owner: ts.Node = e;
      while (owner.parent && !ts.isClassLike(owner)) owner = owner.parent;
      const member = ts.isClassLike(owner)
        ? owner.members.find((m) => m.name?.getText() === e.name.text)
        : undefined;
      const start =
        member && ts.isPropertyDeclaration(member) && member.initializer;
      const reads = fieldsOf(owner).get(e.name.text) ?? [];
      if (isRead(reads)) continue;
      addHeld(start ? [start] : [], { fate: fateOf(reads) });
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
      const isUnclear = callMayCut(e, next.sources);
      if (isUnclear) addDoubt(e);
      if (nameOf(f) !== 'map') {
        const given = e.arguments.map((a) => functionBehind(a, next.sources));
        if (given.some((g) => g && mayCut(g, next.sources))) addDoubt(e);
      }
      if (isOwn(f) || !(isMethod || isPlain)) {
        addMixed(listed ?? limitBehind({ ...next, e: f }));
        const own = !isUnclear && functionBehind(f, next.sources);
        if (own)
          e.arguments.forEach((a, i) => givesBack(own)[i] !== false && add(a));
        continue;
      }
      const isMade =
        next.isMade ||
        !(KEEPS_SHORT.test(nameOf(f)) || KEEPS.test(globalName(e)));
      if (isMethod && ts.isPropertyAccessExpression(f))
        add(f.expression, { isMade });
      for (const a of e.arguments) {
        const inside = listedIn(a);
        if (inside && isCount(inside)) addMixed(inside);
        else add(a, { isMade });
      }
    } else {
      addMixed(listedIn(e));
      const isPlain =
        (ts.isNewExpression(e) && isPlainNew(e)) ||
        ts.isMetaProperty(e) ||
        e.kind === ts.SyntaxKind.ThisKeyword;
      if (!isPlain) addDoubt(e);
    }
  }
  return out;
}

/** How many functions one after the other are followed to their callers. */
const MAX_CALLERS = 3;
/** What was found for each parameter, by how far it was followed. */
const doubtsOf = oncePer(
  (_: Sources) => new Map<string, ts.Node | undefined>()
);

/** Something at a place that calls the function of the parameter `id` which may
 * keep small what it gives; that is no proof for the others that call it. */
function doubtInCallers(id: ts.Identifier, given: Given): ts.Node | undefined {
  const { sources, isSystem, callers = MAX_CALLERS } = given;
  const at = writtenAt(id);
  if (!at || isSystem || callers === 0) return undefined;
  const key = `${at.getSourceFile().fileName}:${at.pos}:${id.text}:${callers}`;
  const all = doubtsOf(sources);
  if (all.has(key)) return all.get(key);
  all.set(key, undefined);
  for (const { at: call, e } of argumentsFor(id, sources)) {
    const next = { e: e!, sources, isText: given.isText, isSystem };
    const parts = e && readParts({ ...next, callers: callers - 1 }, call);
    const doubt = parts ? (parts.limit ?? doubtOf(parts, call)) : call;
    if (doubt) {
      all.set(key, doubt);
      return doubt;
    }
  }
  return undefined;
}

/** Many calls may send the same variable. */
const known = oncePer(
  (_: readonly ts.Identifier[]) => new Map<string, Parts>()
);
function partsOf(given: Given, sent: ts.CallExpression): Parts {
  const e = unwrap(given.e);
  if (!ts.isIdentifier(e)) return readParts(given, sent);
  const parts = known(historyOf(e).read);
  const key = `${given.isText} ${given.isSystem}`;
  const found = parts.get(key) ?? readParts(given, sent);
  if (!found.isHere) parts.set(key, found);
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
  call,
  options,
  key,
  inputs,
  sources,
}: {
  call: ts.CallExpression;
  options: ts.ObjectLiteralExpression;
  key: string;
  inputs: readonly string[];
  sources: Sources;
}): Parts | null {
  /** What a spread may give in the place of the rest. */
  const doubts: ts.Node[] = [];
  const read = (e: ts.Expression) => {
    const isText = key !== 'messages';
    return partsOf({ e, sources, isText, isSystem: false }, call);
  };
  const parts = (e: ts.Expression) => {
    const found = read(e);
    return { ...found, doubts: [...doubts, ...found.doubts] };
  };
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
          return { limit: from, isOpen: !isSureCut(from, sources), doubts };
      } else if (!ts.isObjectLiteralExpression(from)) {
        const limit = listedIn(from);
        if (limit) return { limit, isOpen: true, doubts };
        if (mayGive(from, inputs)) doubts.push(...read(from).doubts);
      }
    } else if (name === key) {
      if (ts.isPropertyAssignment(p)) return parts(p.initializer);
      return ts.isShorthandPropertyAssignment(p) ? parts(p.name) : null;
    } else if (name && inputs.includes(name)) isReplaced = true;
  }
  return { isOpen: false, doubts };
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
  const inputs = input.filter((key) => !isSystemKey(key));
  const isWhole = ts.isObjectLiteralExpression(options);
  const given = isWhole
    ? inputs.flatMap(
        (key) => givenFor({ call, options, key, inputs, sources }) ?? []
      )
    : [partsOf({ e: arg, sources, isText: false, isSystem: false }, call)];
  const limit = isWhole && given.find((g) => g.limit)?.limit;
  if (!limit) {
    const doubt = given.map((g) => doubtOf(g, call)).find(Boolean);
    if (!doubt) return null;
    const name = ts.isCallExpression(doubt) ? calleeOf(doubt) : '';
    const at = doubt.getSourceFile() === sf ? doubt : call;
    return {
      safeguard,
      form: name || 'not clear',
      line: lineOf(sf, at),
      isPart: true,
    };
  }
  const isPart =
    // `options.prompt = doc` after the limit.
    isChanged(arg) ||
    given.some((g) => g.isOpen) ||
    input.filter(isSystemKey).some((key) => {
      const e = optionAt(options, key);
      return (
        !!e &&
        partsOf({ e, sources, isText: true, isSystem: true }, call).isOpen
      );
    }) ||
    options.properties.some(
      (p) =>
        ts.isSpreadAssignment(p) &&
        (isChanged(p.expression) || mayGive(p.expression, input))
    );
  const found = {
    safeguard,
    form: ts.isCallExpression(limit) ? calleeOf(limit) : 'length',
    line: lineOf(sf, limit.getSourceFile() === sf ? limit : call),
  };
  return isPart ? { ...found, isPart: true } : found;
}
