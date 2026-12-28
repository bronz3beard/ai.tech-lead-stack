/**
 * The name of a small model in the `model` option of a call, when it is not
 * known to be the id of the model that is asked: a function of the project may
 * take it as a key, or a setting may replace it. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { lineOf, unwrap } from './ast';
import { bindingOf, literalText } from './classify-provider';
import { findOption, optionAt } from './options';
import { isSmallModel } from './required-controls';
import { importedFile, type Sources } from './trace-client';
import { isName } from './variables';

/** So much is written in the option of no real call. */
const MAX_NODES = 500;

/** The calls around the name of a small model that is written in `model` or in a
 * `const` it uses, outermost first; none of them when there is too much to look
 * through, undefined when there is no such name. */
function aroundName(model: ts.Expression): ts.CallExpression[] | undefined {
  const seen = new Set<ts.Node>([model]);
  const todo: { n: ts.Node; calls: ts.CallExpression[] }[] = [
    { n: model, calls: [] },
  ];
  for (let next = todo.pop(); next; next = todo.pop()) {
    const { n } = next;
    if (isSmallModel(literalText(n))) return next.calls;
    if (seen.size > MAX_NODES) return [];
    const calls = ts.isCallExpression(n) ? [...next.calls, n] : next.calls;
    const add = (c: ts.Node) => {
      if (!seen.has(c)) todo.push({ n: c, calls });
      seen.add(c);
    };
    const init = ts.isIdentifier(n) && !isName(n) ? bindingOf(n) : null;
    // `models.best`: the others in that object are not asked.
    const one = ts.isPropertyAccessExpression(n)
      ? findOption(n.expression, n.name.text)
      : null;
    if (init) add(init);
    else if (one?.value && one.seen) add(one.value);
    else ts.forEachChild(n, add);
  }
  return undefined;
}

/** The file to open to see whether a small model is asked: that of the function
 * its name is given to, else the place of the call. */
export function smallModelIn(
  call: ts.CallExpression,
  sources: Sources
): string | undefined {
  const sf = call.getSourceFile();
  const model = optionAt(call.arguments[0], 'model');
  const calls = model && aroundName(model);
  if (!calls) return undefined;
  for (const n of calls.reverse()) {
    let root = unwrap(n.expression);
    while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression);
    const file = ts.isIdentifier(root) && importedFile({ id: root, sources });
    if (file) return file.fileName;
  }
  return `${sf.fileName}:${lineOf(sf, call)}`;
}
