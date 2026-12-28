/**
 * What code does with the files that it names: `evals/results.json` may be
 * written, read, handed on or only shown. TypeScript AST only, pure.
 */
import ts from 'typescript';

import { oncePer } from './ast';
import { literalText } from './classify-provider';
import { valueOf } from './options';
import { isAround } from './sure-uses';
import { lastName } from './test-files';
import { readsOf } from './variables';

/** So many places are read for one name. */
const MAX_USES = 200;
/** These give a path back. */
const GIVES_PATH = /^(?:join|resolve|normalize|fileURLToPath|URL|String)$/;

/** Stands for each part that is not written out. */
const ANY = '*';
/** The last name in a path: `results` for `evals/results/*.json`. */
export const lastIn = (path: string) =>
  path
    .split('/')
    .filter((s) => s !== '' && !/^\.+$/.test(s) && !s.includes(ANY))
    .at(-1);
/** `out/*.json` for `` `out/${day}.json` ``, with `of` for each value in it. */
const textOf = (
  e: ts.Node,
  of: (e: ts.Expression) => string = () => ANY
): string | null =>
  ts.isTemplateExpression(e)
    ? e.templateSpans.reduce(
        (text, s) => text + of(s.expression) + s.literal.text,
        e.head.text
      )
    : literalText(e);

/** A path as far as it is written out. */
function writtenOut(e: ts.Expression | undefined, steps = 5): string {
  if (!e || steps === 0) return ANY;
  const x = valueOf(e);
  const next = (part?: ts.Expression) => writtenOut(part, steps - 1);
  const text = textOf(x, next);
  if (text !== null) return text;
  if (ts.isBinaryExpression(x)) {
    const isBoth = x.operatorToken.kind === ts.SyntaxKind.PlusToken;
    return (isBoth ? next(x.left) : '') + next(x.right);
  }
  if (ts.isNewExpression(x)) return next(x.arguments?.[0]);
  return ts.isCallExpression(x) && GIVES_PATH.test(lastName(x))
    ? x.arguments.map(next).join('/')
    : ANY;
}
/** The last name in a path that is written out: `results` for
 * `` join(root, 'results', `${day}.json`) ``. */
export const nameIn = (path: ts.Expression | undefined) =>
  lastIn(writtenOut(path));

/** The functions that get a path; null when it goes elsewhere. */
function goesTo(path: ts.Node): (string | null)[] {
  const out: (string | null)[] = [];
  const todo = [path];
  // The list grows while it is read.
  for (const n of todo) {
    if (todo.length > MAX_USES) return [null];
    const { parent: p } = n;
    const isGiven = ts.isCallExpression(p) || ts.isNewExpression(p);
    const by = isGiven ? lastName(p as ts.CallExpression) : null;
    if (
      isAround(p) ||
      ts.isTemplateSpan(p) ||
      ts.isTemplateExpression(p) ||
      ts.isBinaryExpression(p) ||
      (by && GIVES_PATH.test(by))
    )
      todo.push(p);
    else if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) {
      todo.push(...readsOf(p.name).slice(0, MAX_USES));
      // Another file may read it.
      if (/^export\b/.test(p.parent.parent.getText())) out.push(null);
    } else out.push(ts.isImportDeclaration(p) ? 'import' : by);
  }
  return out;
}
/** Each last name of a path in a file → what gets it. */
export const pathUses = oncePer((sf: ts.SourceFile) => {
  const out = new Map<string, (string | null)[]>();
  // A list, for code can be nested deeper than the stack allows.
  const todo: ts.Node[] = [sf];
  for (const n of todo) {
    const name = lastIn(textOf(n) ?? '');
    if (name) {
      const uses = out.get(name) ?? [];
      uses.push(...goesTo(n));
      out.set(name, uses);
    }
    ts.forEachChild(n, (c) => void todo.push(c));
  }
  return out;
});
