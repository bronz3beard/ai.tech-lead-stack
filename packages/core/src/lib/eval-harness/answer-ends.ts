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
import { functionBehind } from './callees';
import { globalName, isLog, KEEPS } from './checks';
import { declaredAs } from './classify-provider';
import { reachedFrom, usersOf } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import {
  givenIn,
  isAround,
  loadsModule,
  textOf,
  usesInFile,
  valueNamesIn,
} from './sure-uses';
import { namesOf } from './test-files';
import { importBehind } from './trace-client';
import { isAssignment, readsOf } from './variables';
import { isEvalFile, isTestPath } from './walk';

/** Methods that compare a value with another one, or ask something of it. */
export const COMPARES =
  /^(?:includes|startsWith|endsWith|match(?:All)?|search|(?:lastI|i)ndexOf|localeCompare|equals|has|some|every|find\w*|filter)$/;
/** Methods that put a value in a list or a map. */
const ADDS = /^(?:push|unshift|add|set|append)$/;
/** The functions that they get are given each part of a list, or what a promise
 * holds. */
const GETS_VALUE = /^(?:map|flatMap|forEach|reduce|then)$/;
/** Packages that only run a function, some at a time or again, or that only
 * colour a text. */
const PASSES_ON =
  /^(?:p-[\w-]+|async-retry|chalk|picocolors|kleur|ansis|colorette)$/;
const OF_TESTS = /^(?:it|test|describe|(?:before|after)(?:Each|All)?)$/;
/** `Math.ceil(answer.length / 4)`: how long it is */
const ROUNDS = /^Math\.(?:ceil|floor|round)$/;
const SHOWS = /^(?:console\.\w+|process\.std(?:out|err)\.write)$/;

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

/** `answers` for `answers.all[0]`. */
function rootOf(e: ts.Expression): ts.Identifier | null {
  let x = unwrap(e);
  while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x))
    x = unwrap(x.expression);
  return ts.isIdentifier(x) ? x : null;
}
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
 * it than to show it or to hand it on. */
export function comesTo({
  starts,
  sources,
  isEnd,
}: {
  starts: readonly ts.Node[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  isEnd: (p: ts.Node, e: ts.Node) => boolean;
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
    if (isLog(call) || SHOWS.test(callee.getText())) return false;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
    const list = ADDS.test(name) ? rootOf(callee) : null;
    if (list) hold(list);
    else seen.add(call);
    const from = importBehind(call.getSourceFile(), callee)?.ref.specifier;
    return !(
      list ||
      KEEPS.test(globalName(call)) ||
      ROUNDS.test(callee.getText()) ||
      GETS_VALUE.test(name) ||
      OF_TESTS.test(namesOf(callee)[0]?.text ?? '') ||
      PASSES_ON.test(from ?? '') ||
      handTo(callee, call.arguments!.indexOf(e as ts.Expression))
    );
  };
  /** The same for one that is made with it: `ask('x')`, `answer.includes('y')`. */
  const asks = (call: Call, e: ts.Node): boolean => {
    seen.add(call);
    const name = ts.isPropertyAccessExpression(e) ? e.name.text : '';
    // `answers.map((a) => …)`, `ask('x').then(console.log)`
    const f = GETS_VALUE.test(name) && call.arguments?.[0];
    return (
      COMPARES.test(name) || (!!f && !handTo(f) && !SHOWS.test(f.getText()))
    );
  };

  /** Follows the value one step, to `p`; whether `p` does more with it. */
  const follow = (p: ts.Node, e: ts.Node): boolean => {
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
        !(isAssignment(p) && p.left === e) &&
        !onlyShows(isLength(p, e) ? p.parent : p)
      );
    return false;
  };

  for (const e of seen) {
    const { parent: p } = e;
    if (!follow(p, e)) continue;
    if (isEnd(p, e)) return true;
    if (ts.isExpression(p)) seen.add(p);
  }
  return false;
}

/** Whether something may judge the values that come from `starts`. `isKept` says
 * whether a call only keeps them. */
export const mayJudge = (
  starts: readonly ts.Node[],
  sources: ReadonlyMap<string, ts.SourceFile>,
  isKept: (call: ts.Node) => boolean = () => false
) => comesTo({ starts, sources, isEnd: (p) => !isKept(p) });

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

/** Whether something may judge the answers that an eval gets: in its own file,
 * or in the files of the repository that it asks through and the app does not
 * use. */
export function judgedEvals({
  entries,
  asksIn,
  isKept,
  ...repository
}: Repository & {
  entries: readonly string[];
  asksIn: ReturnType<typeof askersIn>;
  isKept?: (call: ts.Node) => boolean;
}): (entry: string) => boolean {
  const { sources, graph } = repository;
  const calls = codeCalls(repository.touchpoints);
  const ofEvals = reachedFrom({ graph, from: entries });
  const others = [...sources.keys()].filter(
    (f) => !ofEvals.has(f) && !isTestPath(f) && !isEvalFile(f)
  );
  const ofApp = reachedFrom({ graph, from: others });
  return (entry) => {
    const sf = sources.get(entry);
    if (!sf) return true;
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
    return starts.length === 0 || mayJudge(starts, sources, isKept);
  };
}
