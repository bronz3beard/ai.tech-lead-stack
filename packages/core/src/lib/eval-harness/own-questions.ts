/**
 * Whether code asks a question of its own: a text, a case of a list, what is in
 * a file with a written name. A program that is asked by somebody else is a part
 * of the product. TypeScript AST only, no file access.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { functionBehind, returnsOf } from './callees';
import { argumentsFor, itemsBehind } from './callers';
import { globalName, KEEPS, nameOf } from './checks';
import { fieldValuesOf } from './class-fields';
import { bindingOf } from './classify-provider';
import { nameIn } from './path-uses';
import { importedAs, importOf, type Sources } from './trace-client';
import { historyOf, writtenAt } from './variables';

/** Values are followed through so many others. */
const MAX_DEPTH = 40;
/** `readFileSync`, `readdir`, `createReadStream`, `Bun.file` */
const READS = /^(?:read(?:File|dir|JSON|Json)\w*|createReadStream|file)$/;
const MAKES_LIST = /^(?:Map|Set|URL)$/;
const IS_WORD = /^(?:true|false|null|undefined)$/;

/** Whether a value comes only from what the code says itself. */
export const ownValues = oncePer((sources: Sources) => {
  const known = new Map<ts.Node, boolean>();
  let depth = 0;

  /** What a name stands for, each value that it may have; none for another
   * one. */
  function valuesOf(id: ts.Identifier): readonly (ts.Expression | null)[] {
    const at = writtenAt(id);
    if (!at) {
      const from = importedAs({ id, sources });
      return from && ts.isExpression(from) ? [from] : [];
    }
    const list = itemsBehind(id);
    if (list) return [list];
    if (!ts.isParameter(at.parent)) return historyOf(id).values;
    return [
      ...argumentsFor(id, sources).map(({ e }) => e),
      ...(at.parent.initializer ? [at.parent.initializer] : []),
    ];
  }
  const areOwn = (all: readonly (ts.Expression | null)[]) =>
    all.length > 0 && all.every((e) => !!e && isOwn(e));

  /** Whether a call only gives what it reads in a file of its own, or what it
   * gets in another form: `yaml.load(readFileSync('cases.yml'))`. */
  function isOwnCall(x: ts.CallExpression): boolean {
    const { expression: callee, arguments: args } = x;
    const [first] = args;
    if (READS.test(nameOf(callee)) && first)
      return nameIn(first) !== undefined || isOwn(first);
    if (KEEPS.test(globalName(x))) return areOwn(args);
    if (ts.isPropertyAccessExpression(callee) && isOwn(callee.expression))
      return true;
    const fn = functionBehind(callee, sources);
    if (fn) return areOwn(returnsOf(fn));
    // `prompt('Your question?')` gives what somebody says.
    const given = first && ts.isIdentifier(first) ? bindingOf(first) : first;
    return !!given && /\(/.test(given.getText()) && isOwn(given);
  }

  function read(x: ts.Expression): boolean {
    if (ts.isLiteralExpression(x) || IS_WORD.test(x.getText())) return true;
    if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) {
      const isField = x.expression.kind === ts.SyntaxKind.ThisKeyword;
      return isField && ts.isPropertyAccessExpression(x)
        ? areOwn(fieldValuesOf(x))
        : isOwn(x.expression);
    }
    if (ts.isConditionalExpression(x))
      return isOwn(x.whenTrue) && isOwn(x.whenFalse);
    if (ts.isTemplateExpression(x))
      return x.templateSpans.every((s) => isOwn(s.expression));
    if (ts.isArrayLiteralExpression(x)) return x.elements.every(isOwn);
    if (ts.isSpreadElement(x)) return isOwn(x.expression);
    if (ts.isBinaryExpression(x)) return isOwn(x.left) && isOwn(x.right);
    if (ts.isObjectLiteralExpression(x))
      return x.properties.every((p) =>
        ts.isPropertyAssignment(p)
          ? isOwn(p.initializer)
          : ts.isShorthandPropertyAssignment(p) && isOwn(p.name)
      );
    if (ts.isNewExpression(x))
      return MAKES_LIST.test(globalName(x)) && areOwn(x.arguments ?? []);
    if (ts.isCallExpression(x)) return isOwnCall(x);
    if (!ts.isIdentifier(x)) return false;
    const from = importOf(x.getSourceFile(), x.text)?.ref.specifier;
    return /\.json$/.test(from ?? '') || areOwn(valuesOf(x));
  }

  function isOwn(e: ts.Expression): boolean {
    const x = unwrap(e);
    const before = known.get(x);
    if (before !== undefined || depth === MAX_DEPTH) return !!before;
    known.set(x, false);
    depth += 1;
    const is = read(x);
    depth -= 1;
    known.set(x, is);
    return is;
  }
  return isOwn;
});
