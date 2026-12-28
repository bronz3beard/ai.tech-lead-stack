/**
 * The name of a small model in the `model` option of a call, when it is not
 * known to be the id of the model that is asked: a function of the project may
 * take it as a key, or a setting may replace it. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { lineOf, unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { fieldValuesOf } from './class-fields';
import { bindingOf, literalText, namesIn, written } from './classify-provider';
import { findOption, optionAt } from './options';
import { isSmallModel } from './required-controls';
import { importedAs, importedFile, type Sources } from './trace-client';
import { isName } from './variables';

/** So much is written in the option of no real call. */
const MAX_NODES = 500;

/** What a parameter is when nobody gives it: `(id = 'gpt-4o-mini')`, also in
 * `({ id = 'gpt-4o-mini' })`. */
function defaultOf(id: ts.Identifier): ts.Expression | undefined {
  for (let n: ts.Node = id; n.parent; n = n.parent) {
    if (!ts.isFunctionLike(n)) continue;
    const all = n.parameters.flatMap(
      (p): (ts.ParameterDeclaration | ts.BindingElement)[] =>
        ts.isObjectBindingPattern(p.name) ? [...p.name.elements] : [p]
    );
    const own = all.find((p) => namesIn(p.name).includes(id.text));
    if (own) return own.initializer;
  }
  return undefined;
}

/** What `n` stands for: the value of a name, and what a function of the project
 * gives back. */
function behind(n: ts.Node, sources: Sources): ts.Node[] {
  if (ts.isCallExpression(n)) {
    const fn = functionBehind(n.expression, sources);
    return fn ? returnsOf(fn) : [];
  }
  if (ts.isIdentifier(n) && !isName(n)) {
    const own = bindingOf(n);
    const from = own === null ? defaultOf(n) : importedAs({ id: n, sources });
    return [own ?? from ?? []].flat();
  }
  const isField =
    ts.isPropertyAccessExpression(n) &&
    n.expression.kind === ts.SyntaxKind.ThisKeyword;
  return isField ? fieldValuesOf(n) : [];
}

/** The calls around the name of a small model that is written in `model` or in
 * what that uses, outermost first; none of them when there is too much to look
 * through, undefined when there is no such name. */
function aroundName(
  model: ts.Expression,
  sources: Sources
): ts.CallExpression[] | undefined {
  const seen = new Set<ts.Node>([model]);
  const todo: { n: ts.Node; calls: ts.CallExpression[] }[] = [
    { n: model, calls: [] },
  ];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { n } = next;
    if (!isName(n) && isSmallModel(literalText(n))) return next.calls;
    if (seen.size > MAX_NODES) return [];
    const calls = ts.isCallExpression(n) ? [...next.calls, n] : next.calls;
    const add = (c: ts.Node) => {
      if (!seen.has(c)) todo.push({ n: c, calls });
      seen.add(c);
    };
    behind(n, sources).forEach(add);
    // `models.best`: the others in that object are not asked.
    const one = ts.isPropertyAccessExpression(n)
      ? findOption(
          written(n.expression, (id) => importedAs({ id, sources })),
          n.name.text
        )
      : null;
    if (one?.value && one.seen) add(one.value);
    else ts.forEachChild(n, add);
  }
  return undefined;
}

/** Models that only their maker runs, by their id. */
const HOSTED =
  /^(?:[\w.-]+\/)?(?:gpt-(?!oss)|chatgpt|o\d|claude|gemini|grok|text-embedding)/;

/** The file to open to see whether a small model is asked: that of the function
 * its name is given to, else the place of the call. An address that the code
 * does not tell may be that of this machine. */
export function smallModelIn({
  call,
  modelId,
  isUnreadAddress,
  sources,
}: {
  call: ts.CallExpression;
  modelId: string | null;
  isUnreadAddress: boolean;
  sources: Sources;
}): string | undefined {
  const sf = call.getSourceFile();
  const here = `${sf.fileName}:${lineOf(sf, call)}`;
  if (isUnreadAddress && !HOSTED.test(modelId ?? '')) return here;
  if (modelId !== null) return undefined;
  const model = optionAt(call.arguments[0], 'model');
  const calls = model && aroundName(model, sources);
  if (!calls) return undefined;
  for (const n of calls.reverse()) {
    let root = unwrap(n.expression);
    while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const file = ts.isIdentifier(root) && importedFile({ id: root, sources });
    if (file) return file.fileName;
  }
  return here;
}
