/**
 * Local-model safeguards around an SDK call (plan E1f, LR7), read from the AST
 * of the call and its enclosing function, never guessed. Retries or budgets
 * written under other names are a known miss.
 */
import ts from 'typescript';

import { enclosingFunction, lineOf, oncePer, unwrap } from './ast';
import { isFunction, functionBehind } from './callees';
import { nameOf } from './checks';
import { declaredAs } from './classify-provider';
import { goesOnAfter, goesOnUnless, isOneTurn } from './goes-round';
import { contextBudget, type InputOptions } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import { isNothing, optionAt, valueOf } from './options';
import { parseOfResult } from './result-uses';
import { reachesRetry } from './sure-retries';
import { type Again, secondTry, wrapperOf } from './second-tries';
import {
  importBehind,
  originOf,
  type Sources,
  specifierOf,
} from './trace-client';

type Evidence = Touchpoint['safeguardEvidence'][number];

/** Options of the AI SDK. The first two are the older names of the other two. */
const REPAIR_KEYS = [
  'experimental_repairText',
  'experimental_repairToolCall',
  'repairText',
  'repairToolCall',
];
const AI_SDK_INPUT: InputOptions = {
  // The last two are those of `embed` and `embedMany`.
  input: ['prompt', 'messages', 'system', 'value', 'values'],
  contextSize: 'providerOptions.ollama.num_ctx',
};

/** What a function gives back. */
const givenBy = (fn: ts.FunctionLikeDeclaration): ts.Expression[] =>
  fn.body && !ts.isBlock(fn.body)
    ? [fn.body as ts.Expression]
    : stepsIn(fn.body!).flatMap((s) =>
        ts.isReturnStatement(s) && s.expression ? [s.expression] : []
      );

/** Whether `e` surely is a function that can give a repaired text: also one
 * that another function makes. */
function isRepair(e: ts.Node, sources: Sources, steps = 3): boolean {
  const fn = isFunction(e) ? e : functionBehind(e as ts.Expression, sources);
  if (fn) return givenBy(fn).some((x) => !isNothing(valueOf(x)));
  const x = valueOf(e as ts.Expression);
  const by = ts.isCallExpression(x) ? unwrap(x.expression) : x;
  const maker = by !== x && functionBehind(by, sources);
  if (maker)
    return (
      steps > 0 &&
      givenBy(maker).some((made) => isRepair(made, sources, steps - 1))
    );
  // A name that nothing declares or imports is a part of the code left out.
  return (
    ts.isIdentifier(by) && declaredAs(by) === undefined && !specifierOf(by)
  );
}

/** (a) An option that repairs a bad answer. */
function repairOf(call: ts.CallExpression, sources: Sources): Again | null {
  const [options] = call.arguments;
  if (!options) return null;
  const all = valueOf(options);
  const methods = ts.isObjectLiteralExpression(all)
    ? all.properties.filter(ts.isMethodDeclaration)
    : [];
  for (const form of REPAIR_KEYS) {
    const by =
      optionAt(options, form) ?? methods.find((m) => m.name.getText() === form);
    if (by) return { form, at: call, isSure: isRepair(by, sources) };
  }
  return null;
}

/** Where the packages for Ollama take the context size: at the call, and in the
 * settings of the model. */
const CALL_SIZE = 'providerOptions.ollama.options.num_ctx';
const MODEL_SIZES = ['options.num_ctx', 'numCtx'];
/** A package that asks up to three times by itself for an object or a tool call
 * that can be read, unless it is told not to. */
const ASKS_AGAIN = /^ai-sdk-ollama(?:\/|$)/;

/** Where the code in `root`, without the functions there, waits or leaves. */
const stepsIn = oncePer((root: ts.Node): ts.Node[] => {
  const out: ts.Node[] = [];
  const todo = [root];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (
      ts.isAwaitExpression(n) ||
      ts.isForOfStatement(n) ||
      ts.isReturnStatement(n) ||
      ts.isBreakStatement(n)
    )
      out.push(n);
    ts.forEachChild(n, (c) => {
      if (!ts.isFunctionLike(c)) todo.push(c);
    });
  }
  return out;
});

/** `streamText(…)`, `client.messages.stream(…)`, `create({ stream: true })`. */
function isStream(call: ts.CallExpression): boolean {
  const [options] = call.arguments;
  return (
    /^stream|Stream$/.test(nameOf(call.expression)) ||
    (!!options &&
      ts.isObjectLiteralExpression(options) &&
      options.properties.some(
        (p) =>
          p.name?.getText() === 'stream' &&
          !(ts.isPropertyAssignment(p) && p.initializer.getText() === 'false')
      ))
  );
}

/** What a stream gives when it is complete; it fails when the stream did. */
const WHOLE = /^(?:text|object|output|final[A-Z]\w*)$/;

/** Whether `code` waits for the whole answer of a call. A streamed one fails
 * while it is read, which may be long after the call. */
function isComplete(call: ts.CallExpression, code: ts.Node): boolean {
  if (!isStream(call)) return true;
  let at: ts.Node = call;
  while (ts.isExpression(at.parent) && unwrap(at.parent) === call)
    at = at.parent;
  const name = ts.isVariableDeclaration(at.parent) ? at.parent.name : null;
  const isAnswer = (e: ts.Expression) =>
    unwrap(e) === call || (!!name && unwrap(e).getText() === name.getText());
  const wholes = (name && ts.isObjectBindingPattern(name) ? name.elements : [])
    .filter((e) => WHOLE.test((e.propertyName ?? e.name).getText()))
    .map((e) => e.name.getText());
  const isWhole = (n: ts.Node) => {
    if (ts.isForOfStatement(n))
      return !!n.awaitModifier && isAnswer(n.expression);
    if (!ts.isAwaitExpression(n)) return false;
    const given = unwrap(n);
    const e = ts.isCallExpression(given) ? unwrap(given.expression) : given;
    return ts.isPropertyAccessExpression(e)
      ? WHOLE.test(e.name.text) && isAnswer(e.expression)
      : wholes.includes(e.getText());
  };
  return stepsIn(code).some(isWhole);
}

/** Whether a `try` waits for the answer, so that its `catch` gets a failure. */
function isWaitedFor(call: ts.CallExpression, code: ts.Block): boolean {
  if (isStream(call)) return isComplete(call, code);
  let n: ts.Node = call;
  for (; !ts.isStatement(n) && !ts.isFunctionLike(n); n = n.parent) {
    if (ts.isAwaitExpression(n)) return true;
    const { parent: p } = n;
    // `const answer = ask(); … await answer`
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name))
      return stepsIn(code).some(
        (s) =>
          ts.isAwaitExpression(s) && unwrap(s).getText() === p.name.getText()
      );
  }
  return false;
}

/** (c) The call sits in a callback passed to a retry wrapper. */
function retryWrapper(call: ts.CallExpression, sources: Sources): Again | null {
  for (let n: ts.Node = call; n.parent; n = n.parent) {
    const p = n.parent;
    if (
      isFunction(n) &&
      ts.isCallExpression(p) &&
      p.arguments.includes(n as ts.Expression)
    ) {
      const by = wrapperOf(p, n, sources);
      const isSure =
        !!by?.isSure &&
        isComplete(call, n) &&
        reachesRetry({ call, fn: n, sources });
      if (by) return { ...by, isSure };
    }
  }
  return null;
}

/** The nearest `try` with a `catch` around `n`, inside `loop`. */
function tryAround(n: ts.Node, loop: ts.Node): ts.TryStatement | null {
  for (let x = n; x.parent && x.parent !== loop; x = x.parent) {
    const p = x.parent;
    if (ts.isTryStatement(p) && p.tryBlock === x && p.catchClause) return p;
  }
  return null;
}

/** Whether a loop goes on after every failure of the call, and after every
 * answer that the check of it does not take. */
function goesRound({
  call,
  parse,
  loop,
  sources,
}: {
  call: ts.CallExpression;
  parse: ts.CallExpression | null;
  loop: ts.IterationStatement;
  sources: Sources;
}): boolean {
  const after = (failed: ts.CallExpression): boolean | null => {
    const at = tryAround(failed, loop);
    return at && goesOnAfter({ at, failed, loop, sources });
  };
  if (after(call) === false) return false;
  if (!parse) return true;
  const isSafe = nameOf(parse.expression).startsWith('safe');
  if (isSafe && !goesOnUnless({ check: parse, loop, sources })) return false;
  return after(parse) ?? isSafe;
}

/**
 * (b) The nearest loop around the call, inside the same function, either has a
 * `try … catch` around the call or parses the call's own result. It is surely a
 * retry only when a success ends it and a failure does not: a loop over data
 * goes on after both.
 */
function loopRetry(call: ts.CallExpression, sources: Sources): Again | null {
  let loop: ts.Node = call;
  while (!ts.isIterationStatement(loop, false)) {
    if (!loop.parent || ts.isFunctionLike(loop)) return null;
    loop = loop.parent;
  }
  const own = tryAround(call, loop);
  const parse = parseOfResult({ scope: loop.statement, call, sources });
  const at = own ?? parse;
  if (!at) return null;
  const around = own ?? tryAround(at, loop);
  const isEnd = (n: ts.Node) =>
    (ts.isReturnStatement(n) || ts.isBreakStatement(n)) &&
    n.end >= call.end &&
    !(around && n.pos >= around.catchClause!.pos && n.end <= around.end);
  const isSure =
    goesRound({ call, parse, loop, sources }) &&
    stepsIn(loop.statement).some(isEnd) &&
    (own === null || isWaitedFor(call, own.tryBlock)) &&
    !isOneTurn(loop);
  return { form: own ? 'loop-try' : 'loop-parse', at, isSure };
}

/** (d) The function around the call is given to a retry wrapper by its name, or
 * something else may run it again. */
function namedRetry(call: ts.CallExpression, sources: Sources): Again | null {
  const by = secondTry(call, sources);
  const home = enclosingFunction(call);
  return by && { ...by, isSure: by.isSure && !!home && isComplete(call, home) };
}

/** The call that makes the model, `ollama('gemma4:12b')`. */
function modelCall(call: ts.CallExpression): ts.CallExpression | null {
  const model = optionAt(call.arguments[0], 'model');
  const made = model && valueOf(model);
  return made && ts.isCallExpression(made) ? made : null;
}

/** (e) The package of the model may ask again. */
function packageRetry(call: ts.CallExpression, sources: Sources): Again | null {
  const made = modelCall(call);
  if (!made) return null;
  const f = unwrap(made.expression);
  const node = ts.isPropertyAccessExpression(f) ? f.expression : f;
  const sf = call.getSourceFile();
  const from = originOf({ node, sf, sources, hops: 3, isWide: true });
  const specifier =
    from && 'node' in from
      ? importBehind(from.sf, from.node)?.ref.specifier
      : from?.specifier;
  return specifier && ASKS_AGAIN.test(specifier)
    ? { form: specifier, at: call, isSure: false }
    : null;
}

const isSized = (call: ts.CallExpression): boolean =>
  !!optionAt(call.arguments[0], CALL_SIZE) ||
  MODEL_SIZES.some((key) => optionAt(modelCall(call)?.arguments[1], key));

export function detectSafeguards({
  sf,
  call,
  options = AI_SDK_INPUT,
  sources = new Map(),
}: {
  sf: ts.SourceFile;
  call: ts.CallExpression;
  options?: InputOptions;
  sources?: Sources;
}): Pick<Touchpoint, 'hasRetry' | 'hasContextBudget' | 'safeguardEvidence'> {
  const retry =
    repairOf(call, sources) ??
    retryWrapper(call, sources) ??
    loopRetry(call, sources) ??
    namedRetry(call, sources) ??
    packageRetry(call, sources);
  const evidence = [
    retry && {
      safeguard: 'retry' as const,
      form: retry.form,
      line: lineOf(sf, retry.at),
      ...(!retry.isSure && { isPart: true as const }),
    },
    isSized(call)
      ? {
          safeguard: 'context-budget' as const,
          form: 'num_ctx',
          line: lineOf(sf, call),
        }
      : contextBudget({ call, sources, ...options }),
  ].filter((e): e is Evidence => e !== null);
  return {
    hasRetry: retry?.isSure ?? false,
    hasContextBudget: evidence.some(
      (e) => e.safeguard === 'context-budget' && !e.isPart
    ),
    safeguardEvidence: evidence,
  };
}
