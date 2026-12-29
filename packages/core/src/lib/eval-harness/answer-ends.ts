/**
 * What an eval does with the answers that it gets: something there may judge
 * them (a comparison, an assertion, a scorer, another model), or they are only
 * shown. Each answer is followed from the code that asks for it to every place
 * where it ends, also in the functions of the repository that get it. A place
 * of a form that is not known here may judge it. Syntax only, no file access.
 */
import ts from 'typescript';

import {
  callsByLine,
  enclosingFunction,
  importsOf,
  oncePer,
  unwrap,
} from './ast';
import { functionBehind, isFunction } from './callees';
import { globalName, isError, isLog, KEEPS } from './checks';
import { declaredAs } from './classify-provider';
import { reachedFrom, usersOf } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { ADDS, keepersOf, rootOf, tableOf } from './kept-answers';
import { ONLY_SHOWN, ONLY_THERE } from './note';
import {
  firstName,
  givenIn,
  isAround,
  loadsModule,
  memberAsked,
  textOf,
  usesInFile,
  valueNamesIn,
} from './sure-uses';
import { namesOf } from './test-files';
import { importBehind } from './trace-client';
import { isAssignment, readsOf } from './variables';
import { isEvalFile, isTestPath } from './walk';
import {
  givesScore,
  givesYesNo,
  isAnyMatch,
  isComparedList,
  isCondition,
  isMember,
  isPick,
  isScore,
  isShould,
  isTextParse,
  isWeakClaim,
  judgesByName,
  keptAs,
  methodAfter,
  partAsked,
  partNamed,
  satisfiedIn,
  type Says,
  saysAt,
  scoredIn,
  wantsMore,
} from './weak-answers';

/** Methods that compare a value with another one, or ask something of it. */
export const COMPARES =
  /^(?:includes|startsWith|endsWith|match(?:All)?|search|(?:lastI|i)ndexOf|localeCompare|equals|has|some|every|find\w*|filter)$/;
/** The functions that they get are given each part of a list, or what a promise
 * holds. */
const GETS_VALUE = /^(?:map|flatMap|forEach|reduce|then)$/;
/** The functions that they get say which parts of a list are looked for. */
const PICKS = /^(?:some|every|filter|find\w*)$/;
/** Packages that only run a function, some at a time or again, or that only
 * colour a text. */
const PASSES_ON =
  /^(?:p-[\w-]+|async-retry|chalk|picocolors|kleur|ansis|colorette)$/;
const OF_TESTS = /^(?:it|test|describe|(?:before|after)(?:Each|All)?)$/;
/** `Math.ceil(answer.length / 4)`: how long it is */
const ROUNDS = /^Math\.(?:ceil|floor|round)$/;
/** It gives `{ status, value }` for each answer. */
const ALL_SETTLED = 'Promise.allSettled';
const SHOWS = /^(?:console\.\w+|process\.std(?:out|err)\.write)$/;
/** What it gets is only shown, also in the text of an error. */
const isShowing = (n: ts.Node): boolean => isLog(n) || isError(n);

/** The value goes on in what is around it. */
const goesOn = (p: ts.Node, e: ts.Node) =>
  isAround(p) ||
  ts.isSpreadElement(p) ||
  ts.isTemplateSpan(p) ||
  ts.isTemplateExpression(p) ||
  ts.isArrayLiteralExpression(p) ||
  ts.isObjectLiteralExpression(p) ||
  ts.isObjectLiteralElement(p) ||
  ts.isArrowFunction(p) ||
  ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
    p.expression === e) ||
  (ts.isConditionalExpression(p) && p.condition !== e) ||
  (ts.isPrefixUnaryExpression(p) &&
    p.operator === ts.SyntaxKind.ExclamationToken) ||
  (ts.isBinaryExpression(p) &&
    /^(?:[+*/]|\?\?|\|\||,)$/.test(p.operatorToken.getText()));

/** Whether a statement does no more than show something. */
const isShown = (s: ts.Statement | undefined): boolean =>
  !s ||
  (ts.isBlock(s)
    ? s.statements.every(isShown)
    : ts.isExpressionStatement(s) && isLog(s.expression));

/** `if (…) console.log('long')` */
const onlyShows = (s: ts.Node): boolean =>
  ts.isIfStatement(s) && isShown(s.thenStatement) && isShown(s.elseStatement);
/** `answer.length > 100` */
const isLength = (p: ts.Node, e: ts.Node): boolean =>
  ts.isBinaryExpression(p) &&
  /^[<>]=?$/.test(p.operatorToken.getText()) &&
  ts.isPropertyAccessExpression(e) &&
  e.name.text === 'length';

type Call = ts.CallExpression | ts.NewExpression;

/** Whether the values that come from `starts` come to a place that `isEnd` looks
 * for. It is asked about each place `p` that gets a value `e` and does more with
 * it than to show it or to hand it on. With `leaves` the values are told apart
 * from what is made of them: it says of each step, and of each name that would
 * hold one, whether what goes on there is another value. */
export function comesTo({
  starts,
  sources,
  isEnd,
  leaves,
}: {
  starts: readonly ts.Node[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  isEnd: (p: ts.Node, e: ts.Node) => boolean;
  leaves?: (p: ts.Node, e?: ts.Node) => boolean;
}): boolean {
  // The set grows while it is read.
  const seen = new Set(starts);
  /** The variables and functions whose uses are in it. */
  const done = new Set<object>();
  const addAll = (key: object, uses: () => readonly ts.Node[]) => {
    if (done.has(key)) return;
    done.add(key);
    for (const use of uses()) seen.add(use);
  };
  const hold = (name: ts.Node | undefined) => {
    for (const id of givenIn(name)) {
      if (leaves?.(id)) continue;
      const reads = readsOf(id);
      addAll(reads, () => reads);
    }
  };
  /** What a function gives back goes to those that call it; what is given back
   * at the top of a file of CommonJS goes nowhere. */
  const giveBack = (f: ts.Node | undefined) => {
    if (!f) return;
    const owner = ts.isClassElement(f) ? f.parent : f;
    const isNamed =
      ts.isFunctionDeclaration(owner) || ts.isClassDeclaration(owner);
    if (!isNamed) seen.add(owner);
    else if (owner.name) addAll(owner, () => usesInFile(owner.name!));
  };
  /** `f` gets the value, at the place `i` or at any. */
  const handTo = (f: ts.Expression, i?: number): boolean => {
    const own = functionBehind(f, sources);
    own?.parameters.forEach((p, at) => {
      if (i === undefined || at === i || p.dotDotDotToken) hold(p.name);
    });
    return !!own;
  };
  /** Whether a call does more with the value `e` that it gets. */
  const takes = (call: Call, e: ts.Node): boolean => {
    const { expression: callee } = call;
    if (isShowing(call) || SHOWS.test(callee.getText())) return false;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    const list = ADDS.test(name) ? rootOf(callee) : null;
    const own = leaves && functionBehind(callee, sources);
    if (list) hold(list);
    else if (!own || !givesScore(own)) seen.add(call);
    const from = importBehind(call.getSourceFile(), callee)?.ref.specifier;
    return !(
      list ||
      KEEPS.test(globalName(call)) ||
      ROUNDS.test(callee.getText()) ||
      GETS_VALUE.test(name) ||
      (leaves && PICKS.test(name)) ||
      OF_TESTS.test(namesOf(callee)[0]?.text ?? '') ||
      PASSES_ON.test(from ?? '') ||
      handTo(callee, call.arguments!.indexOf(e as ts.Expression))
    );
  };
  /** The same for one that is made with it: `ask('x')`, `answer.includes('y')`. */
  const asks = (call: Call, e: ts.Node): boolean => {
    const name = ts.isPropertyAccessExpression(e) ? e.name.text : '';
    // `it.each(answers)('…', (answer) => …)`
    if (leaves && OF_TESTS.test(namesOf(call.expression)[0]?.text ?? ''))
      for (const f of call.arguments ?? []) handTo(f);
    const isPicking = !!leaves && PICKS.test(name);
    // `answers.map((a) => …)`, `ask('x').then(console.log)`
    const f = (isPicking || GETS_VALUE.test(name)) && call.arguments?.[0];
    const at = leaves && (name === 'reduce' ? 1 : 0);
    const isOwn = !!f && handTo(f, at);
    // What a function that is written here gives comes from the function.
    const isGiven = !!leaves && isOwn && isFunction(unwrap(f));
    if (!isGiven || (ts.isCallExpression(call) && isPick(call))) seen.add(call);
    if (isPicking && (isOwn || (f && f.getText() === 'Boolean'))) return false;
    return COMPARES.test(name) || (!!f && !isOwn && !SHOWS.test(f.getText()));
  };

  /** Follows the value one step, to `p`; whether `p` does more with it. */
  const follow = (p: ts.Node, e: ts.Node): boolean => {
    if (isShould(p)) return true;
    if (goesOn(p, e)) seen.add(p);
    else if (ts.isCallExpression(p) || ts.isNewExpression(p))
      return (p.expression === e ? asks : takes)(p, e);
    else if (ts.isVariableDeclaration(p)) hold(p.name);
    else if (ts.isForOfStatement(p)) hold(p.initializer);
    else if (isAssignment(p) && p.right === e) {
      const to = rootOf(p.left);
      if (to) hold(to);
      seen.add(p);
      return !to;
    } else if (ts.isReturnStatement(p)) giveBack(enclosingFunction(p));
    else
      return (
        !ts.isExpressionStatement(p) &&
        !ts.isVoidExpression(p) &&
        !ts.isThrowStatement(p) &&
        !(isAssignment(p) && p.left === e) &&
        !onlyShows(isLength(p, e) ? p.parent : p)
      );
    return false;
  };

  for (const e of seen) {
    const { parent: p } = e;
    if (leaves?.(p, e) || !follow(p, e)) continue;
    if (isEnd(p, e)) return true;
    if (ts.isExpression(p)) seen.add(p);
  }
  return false;
}

/** Why nothing judges the answers that come from `starts`; empty when something
 * may. A check that only looks whether there is an answer judges none. `isKept`
 * says whether a call only keeps them. */
export function whyNotJudged({
  starts,
  sources,
  isKept = () => false,
}: {
  starts: readonly ts.Node[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  isKept?: (call: ts.Node) => boolean;
}): string {
  /** Members in which the eval keeps whole answers, and those for what it found
   * out about them. */
  const names = new Set<string>();
  const results = new Set<string>();
  /** Where a part of an answer stands, by the name of the part. */
  const parts = new Map<ts.Node, string>();
  /** What only says whether there is an answer. */
  const said = new Map<ts.Node, Says>();
  /** Members of what keeps an answer in another one: `c.q` beside `c.got`. */
  const fields = new Map<ts.Node, string>();
  let scored: ts.Node[] = [];
  let keepers: ts.Node[] = [];
  const ways = new Set<string>();
  /** What holds such a thing under each of its keys: `byId[c.id] = c`. */
  const tables = new Set<ts.Node>();
  let isAsked = false;
  /** Whether it is known which of the questions have an answer. */
  let isListed = false;

  /** Whether `p` makes something else of an answer. */
  const leaves = (p: ts.Node, e?: ts.Node): boolean => {
    if (!e) {
      const name = ts.isIdentifier(p) ? partNamed(p, names) : null;
      if (name === null) return false;
      for (const id of readsOf(p as ts.Identifier)) parts.set(id, name);
      return true;
    }
    const kept = keptAs(p, e);
    if (kept !== null) names.add(kept);
    // `{ [c.id]: answer }`: each of its members may be an answer.
    const isKeyed = kept?.startsWith('[');
    if (kept !== null && !isKeyed && ts.isObjectLiteralExpression(p.parent))
      return !!keepers.push(p.parent);
    const keeping = keepersOf(p, e);
    if (keeping) {
      keepers.push(...keeping.reads);
      for (const way of keeping.ways) ways.add(way);
      // Such an assignment is a value too.
      if (keeping.name !== null) {
        names.add(keeping.name);
        return !!scored.push(p);
      }
    }
    if (ts.isCallExpression(p) && p.expression.getText() === ALL_SETTLED)
      names.add('status').add('value');
    const says = saysAt(p, e) ?? (isCondition(p, e) ? 'there' : null);
    if (says && ts.isExpression(p)) {
      said.set(p, says);
      isAsked ||= ts.isConditionalExpression(p) && isScore(p);
      return true;
    }
    if (isWeakClaim(p, e)) return (isAsked = true);
    if (isMember(p) && p.expression === e && !isShould(p)) {
      const name = partAsked(p, names);
      if (name !== null) parts.set(p, name);
      return name !== null;
    }
    // It has to be a list: more than that there is one.
    if (ts.isCallExpression(p) && p.expression.getText() === 'Array.isArray') {
      parts.set(p, '');
      return true;
    }
    // `rows.filter((r) => r.a)` gives rows.
    if (ts.isCallExpression(p) && isFunction(e) && isPick(p)) {
      isListed ||= isComparedList(p);
      return (isAsked = true);
    }
    const scores = scoredIn(p, e, sources) ?? satisfiedIn(p, e, sources);
    if (scores) scored.push(...scores);
    if (scores) return (isAsked = true);
    // `answer ?? fail()`
    isAsked ||=
      ts.isBinaryExpression(p) &&
      /^(?:\?\?|\|\|)$/.test(p.operatorToken.getText()) &&
      p.left === e &&
      ts.isCallExpression(unwrap(p.right));
    return false;
  };
  /** The same for something that keeps an answer in one of its members. */
  const leavesKeeper = (p: ts.Node, e?: ts.Node): boolean => {
    if (!e) {
      const own = p.parent;
      if (!ts.isIdentifier(p) || !ts.isBindingElement(own)) return false;
      const reads = readsOf(p);
      // `const { got: { items } } = r`
      let x: ts.Node = own.parent.parent;
      while (ts.isBindingElement(x) && !names.has(firstName(x)))
        x = x.parent.parent;
      if (ts.isBindingElement(x)) {
        const name = partNamed(p, names);
        if (name === null) scored.push(...reads);
        else for (const id of reads) parts.set(id, name);
        return true;
      }
      if (!ts.isObjectBindingPattern(own.parent) || own.dotDotDotToken)
        return false;
      for (const id of reads) fields.set(id, firstName(own));
      return true;
    }
    // `{ result: { got } }`, `c.result = { got }`
    const kept = keptAs(p, e);
    if (kept !== null) ways.add(kept);
    const keeping = keepersOf(p, e);
    keepers.push(...(keeping?.reads ?? []));
    for (const way of keeping?.ways ?? []) ways.add(way);
    if (keeping?.name) ways.add(keeping.name);
    for (const id of tableOf(p, e)) tables.add(id);
    const scores = scoredIn(p, e, sources);
    if (scores) scored.push(...scores);
    if (scores) return (isAsked = true);
    if (isMember(p) && p.expression === e) {
      const name = memberAsked(p);
      const method = methodAfter(p);
      if (name === null || ways.has(name) || tables.has(e)) return false;
      if (!method?.isOwn) fields.set(p, name);
      else if (judgesByName(name)) parts.set(p, name);
      else return false;
      return true;
    }
    return saysAt(p, e) !== null || isCondition(p, e) || isWeakClaim(p, e);
  };
  /** Whether what is done with a whole answer judges it. */
  const isJudge = (p: ts.Node, e: ts.Node): boolean => {
    if (isKept(p) || ts.isTypeOfExpression(p) || isAnyMatch(p)) return false;
    if (isTextParse(p)) {
      names.add('success');
      isAsked = true;
      return false;
    }
    if (ts.isBinaryExpression(p) && p.right === e)
      if (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return false;
    if (!isCondition(p, e)) return true;
    isAsked = true;
    return wantsMore({
      p,
      e,
      said: new Map([[unwrap(e as ts.Expression), 'there']]),
    });
  };

  const done = new Set<ts.Node>();
  const isNew = (n: ts.Node) => !done.has(n) && !!done.add(n);
  let next = starts.filter((n) => {
    const isPart = givesYesNo(n, sources);
    if (isPart) parts.set(n, '');
    return !isPart;
  });
  for (const n of next) done.add(n);
  while (next.length > 0 || keepers.length > 0) {
    if (comesTo({ starts: next, sources, isEnd: isJudge, leaves })) return '';
    const starts = keepers.filter(isNew);
    keepers = [];
    if (comesTo({ starts, sources, isEnd: isJudge, leaves: leavesKeeper }))
      return '';
    // A member may be asked for before it is seen that the eval keeps one there.
    const whole = [...parts, ...fields].filter(([, name]) => names.has(name));
    for (const [n] of whole) parts.delete(n);
    // `byId.a.got`
    const inTable = [...fields.keys()]
      .map((n) => n.parent)
      .filter((p) => isMember(p) && names.has(memberAsked(p) ?? ''));
    next = [...scored, ...whole.map(([n]) => n), ...inTable].filter(isNew);
    scored = [];
    for (const [n, name] of fields)
      if (ways.has(name) || (isMember(n) && tables.has(n.expression)))
        keepers.push(n);
    keepers = keepers.filter((n) => !done.has(n));
  }
  const isKnown = comesTo({
    starts: [...said.keys()],
    sources,
    leaves: (p, e) => {
      const name = e ? keptAs(p, e) : null;
      if (name !== null) results.add(name);
      if (ts.isCallExpression(p) && e && isFunction(e) && isPick(p))
        isListed ||= isComparedList(p);
      isAsked ||=
        name !== null ||
        (isAssignment(p) && p.left.getText() === 'process.exitCode') ||
        // The file that gets it is not followed from here.
        ((ts.isReturnStatement(p) || ts.isArrowFunction(p)) &&
          p.getSourceFile() !== starts[0]?.getSourceFile());
      return false;
    },
    isEnd: (p, e) => {
      if (isKept(p)) return false;
      isAsked = true;
      return wantsMore({ p, e, said });
    },
  });
  const ofParts = [...parts].filter(([, name]) => !results.has(name));
  const isJudged =
    isKnown ||
    isListed ||
    comesTo({
      starts: ofParts.map(([n]) => n),
      sources,
      isEnd: (p) => !isKept(p),
    });
  if (isJudged) return '';
  return isAsked ? ONLY_THERE : ONLY_SHOWN;
}

type Calls = readonly Pick<Touchpoint, 'file' | 'line' | 'class'>[];
type Graph = ReadonlyMap<string, readonly string[]>;
interface Repository {
  touchpoints: Calls;
  sources: ReadonlyMap<string, ts.SourceFile>;
  /** Each file → the files that it may import. */
  graph: Graph;
  targets: (from: string, specifier: string) => readonly string[];
}
const codeCalls = (touchpoints: Calls) =>
  touchpoints.filter((t) => t.class !== 'prompt');

/** Where a file names what it imports of the files that lead to a call, and
 * where it loads one of them. */
export function askersIn({ touchpoints, graph, targets }: Repository) {
  const from = codeCalls(touchpoints).map((t) => t.file);
  const leadHere = reachedFrom({ graph: usersOf(graph), from });
  return oncePer((sf: ts.SourceFile): ts.Node[] => {
    const leads = (specifier: string) =>
      targets(sf.fileName, specifier).some((f) => leadHere.has(f));
    const names = new Set(
      importsOf(sf)
        .filter((i) => leads(i.specifier))
        .flatMap((i) => [
          i.defaultName,
          i.namespace,
          ...i.named.map((n) => n.local),
        ])
    );
    const out: ts.Node[] = valueNamesIn(sf).filter(
      (id) => names.has(id.text) && declaredAs(id) === undefined
    );
    // `const { ask } = await import('../src/a')`
    const visit = (n: ts.Node): void => {
      const loaded = loadsModule(n) && textOf(n.arguments[0]);
      if (loaded && leads(loaded)) out.push(n);
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  });
}

/** Why nothing judges the answers that an eval gets, or nothing when something
 * may: in its own file, or in the files of the repository that it asks through
 * and the app does not use. */
export function unjudgedEvals({
  entries,
  asksIn,
  isKept,
  ...repository
}: Repository & {
  entries: readonly string[];
  asksIn: ReturnType<typeof askersIn>;
  isKept?: (call: ts.Node) => boolean;
}): (entry: string) => string {
  const { sources, graph } = repository;
  const calls = codeCalls(repository.touchpoints);
  const ofEvals = reachedFrom({ graph, from: entries });
  const others = [...sources.keys()].filter(
    (f) => !ofEvals.has(f) && !isTestPath(f) && !isEvalFile(f)
  );
  const ofApp = reachedFrom({ graph, from: others });
  return (entry) => {
    const sf = sources.get(entry);
    if (!sf) return '';
    const files = [...reachedFrom({ graph, from: [entry] })];
    const starts = [
      ...calls
        .filter((t) => t.file === entry)
        .flatMap((t) => callsByLine(sf).get(t.line) ?? [])
        .map((c) => c.node),
      ...files
        .filter((f) => f === entry || !ofApp.has(f))
        .flatMap((f) => asksIn(sources.get(f)!)),
    ];
    return starts.length === 0 ? '' : whyNotJudged({ starts, sources, isKept });
  };
}
