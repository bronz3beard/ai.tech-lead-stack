/**
 * Lists with nothing in them. An eval that goes over one asks its model nothing,
 * so it proves nothing. A list is empty when the code says so (`[]`), or the
 * file that it comes from (`cases.json` with `[]`) or that is not there; any
 * other one may have something in it.
 */
import path from 'node:path';

import ts from 'typescript';

import { callsOf, importsOf, oncePer, pathsIn, unwrap } from './ast';
import { declarationOf, literalText } from './classify-provider';
import { resolveImport } from './import-graph';
import { pathUses } from './path-uses';
import { readCapped } from './read-capped';

type Sources = ReadonlyMap<string, ts.SourceFile>;
/** Each file with data that some code names → whether nothing is in it. */
export type DataFiles = ReadonlyMap<string, boolean>;

const DATA_FILE =
  /(?<![\w.-])[\w.-]{1,100}\.(?:jsonl?|ndjson|ya?ml|csv)(?![\w.-])/g;
/** The whole name of such a file, without a part that a variable gives. */
const IS_DATA = /^[\w.-]+\.(?:jsonl?|ndjson|ya?ml|csv)$/;
/** Functions that need a file that is there. */
const READS = /^(?:import$|require$|(?:read|load|parse|open|createRead)\w*$)/;
/** A file with nothing in it is smaller. */
const MAX_BYTES = 1_000;

/** `[]`, `{}`, `{ "version": 1, "cases": [] }` */
function isNothing(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value !== 'object' || value === null) return false;
  const all = Object.values(value);
  const lists = all.filter(Array.isArray);
  return all.length === 0 || (lists.length > 0 && lists.every(isNothing));
}
function hasNothing(file: string, given: string): boolean {
  const text = given.trim();
  if (text === '' || text === '[]') return true;
  if (!file.endsWith('.json')) return /^[\w-]+:\s*\[\s*\]$/.test(text);
  try {
    return isNothing(JSON.parse(text));
  } catch {
    // Its format may allow comments; such a file has something in it.
    return false;
  }
}

/** Reads the small files with data that the code names. */
export async function readDataFiles({
  root,
  files,
  sources,
}: {
  root: string;
  files: readonly string[];
  sources: Sources;
}): Promise<DataFiles> {
  const named = new Set(
    [...sources.values()].flatMap((sf) => sf.text.match(DATA_FILE) ?? [])
  );
  const data = files.filter((f) => named.has(path.posix.basename(f)));
  const { texts } = await readCapped({
    root,
    files: data,
    maxFileBytes: MAX_BYTES,
  });
  const empty = new Set(
    texts.filter((t) => hasNothing(t.file, t.text)).map((t) => t.file)
  );
  return new Map(data.map((file) => [file, empty.has(file)]));
}

/** What a file does with the lists that have a name: `cases.push(…)`,
 * `cases[0] = …`, `fill(cases)`. */
export const filledIn = oncePer((sf: ts.SourceFile) => {
  const out = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isElementAccessExpression(n.left)
    )
      out.add(n.left.expression.getText());
    ts.forEachChild(n, visit);
  };
  visit(sf);
  for (const { node, callee, receiver } of callsOf(sf)) {
    if (receiver && /^(?:push|unshift|splice|add|set)$/.test(callee))
      out.add(receiver);
    // It gives nothing back, so it may be there to fill the list.
    const isStatement = ts.isExpressionStatement(
      ts.isAwaitExpression(node.parent) ? node.parent.parent : node.parent
    );
    const [first, ...others] = node.arguments;
    if (isStatement && receiver === null && first && others.length === 0)
      out.add(first.getText());
  }
  return out;
});

/** What a name at the top of a file is made with. */
function exportedAs(sf: ts.SourceFile, name: string): ts.Expression | null {
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st) && name === 'default') return st.expression;
    const all = ts.isVariableStatement(st) ? st.declarationList : null;
    const own = all?.declarations.find((d) => d.name.getText() === name);
    if (own) return own.initializer ?? null;
  }
  return null;
}

/** These give the same list, or a part of it. */
const GIVES_PART =
  /^(?:filter|map|flatMap|slice|sort|toSorted|reverse|toReversed|entries|values|keys)$/;
const TAKES_LIST = /^(?:entries|values|keys|from|parse|Set|structuredClone)$/;
/** These call the function that they get for each part of the list. */
const FOR_EACH = /^(?:map|flatMap|forEach|filter|reduce|find|some|every)$/;
/** The option of a kit that holds its cases. */
const HOLDS_CASES = /case|data|row|sample|input|question|example/i;

/** Reads what goes over a list with nothing in it. */
export function overNothing({
  sources,
  dataFiles: known,
}: {
  sources: Sources;
  dataFiles?: DataFiles;
}) {
  const dataFiles: DataFiles = known ?? new Map();
  /** Whether the code names a file with data that is not there, and does
   * nothing but read it: another one may be made when the code runs. */
  const isMissing = (given: string): boolean => {
    const name = path.posix.basename(given);
    return (
      !!known &&
      IS_DATA.test(name) &&
      !/:\/\/|\bnode_modules\b/.test(given) &&
      [...sources.values()].every((sf) =>
        (pathUses(sf).get(name) ?? []).every((by) => by && READS.test(by))
      )
    );
  };
  /** Whether the file at a path in the code has nothing in it, or is not there;
   * null when it is no file with data. */
  const isEmptyFile = (from: string, given: string): boolean | null => {
    const at = path.posix
      .normalize(given.replace(/^.*\$/, ''))
      .replace(/^\/+/, '');
    const beside = path.posix.join(path.posix.dirname(from), at);
    for (const file of [beside, at]) {
      const isEmpty = dataFiles.get(file);
      if (isEmpty !== undefined) return isEmpty;
    }
    const end = `/${at.replace(/^(?:\.\.\/)+/, '')}`;
    const all = [...dataFiles].filter(([file]) => file.endsWith(end));
    if (all.length > 0) return all.every(([, isEmpty]) => isEmpty);
    return isMissing(given) || null;
  };
  /** Whether all files with data that an expression names have nothing in them;
   * null when it names none. */
  const namesEmptyFile = (e: ts.Expression, steps: number): boolean | null => {
    const from = e.getSourceFile().fileName;
    const found: (boolean | null)[] = pathsIn(e).map((p) =>
      isEmptyFile(from, p)
    );
    const visit = (n: ts.Node): void => {
      const init = ts.isIdentifier(n) ? declarationOf(n)?.initializer : null;
      if (init && steps > 0 && pathsIn(init).length > 0)
        found.push(namesEmptyFile(init, steps - 1));
      ts.forEachChild(n, visit);
    };
    visit(e);
    const files = found.filter((isEmpty) => isEmpty !== null);
    return files.length > 0 ? files.every(Boolean) : null;
  };
  const isImportEmpty = (name: ts.Identifier, steps: number): boolean => {
    const sf = name.getSourceFile();
    for (const { specifier, defaultName, named } of importsOf(sf)) {
      const wanted =
        defaultName === name.text
          ? 'default'
          : named.find((n) => n.local === name.text)?.imported;
      if (!wanted) continue;
      const at = { from: sf.fileName, specifier };
      const data = resolveImport({ ...at, files: dataFiles });
      if (data) return dataFiles.get(data)!;
      if (specifier.startsWith('.') && isMissing(specifier)) return true;
      const code = sources.get(resolveImport({ ...at, files: sources }) ?? '');
      const made = code && exportedAs(code, wanted);
      return !!made && !filledIn(code).has(wanted) && isEmpty(made, steps - 1);
    }
    return false;
  };
  function isEmpty(e: ts.Expression, steps = 5): boolean {
    const x = unwrap(e);
    if (steps === 0) return false;
    if (ts.isIdentifier(x)) {
      if (filledIn(x.getSourceFile()).has(x.text)) return false;
      const made = declarationOf(x);
      if (made === undefined) return isImportEmpty(x, steps);
      const isConst = !!made && (made.parent.flags & ts.NodeFlags.Const) !== 0;
      return (
        isConst && !!made.initializer && isEmpty(made.initializer, steps - 1)
      );
    }
    if (ts.isArrayLiteralExpression(x))
      return x.elements.every(
        (n) => ts.isSpreadElement(n) && isEmpty(n.expression, steps - 1)
      );
    if (ts.isPropertyAccessExpression(x))
      return isEmpty(x.expression, steps - 1);
    if (!ts.isCallExpression(x) && !ts.isNewExpression(x)) return false;
    const { expression: callee, arguments: [first] = [] } = x;
    const isMember = ts.isPropertyAccessExpression(callee);
    const name = isMember ? callee.name.text : callee.getText();
    if (
      isMember &&
      GIVES_PART.test(name) &&
      !/^Object$/.test(callee.expression.getText())
    )
      return isEmpty(callee.expression, steps - 1);
    // `require('./cases.json')`, `await import('./cases.json')`
    const module = /^(?:require|import)$/.test(name) && literalText(first);
    if (module) return isEmptyFile(x.getSourceFile().fileName, module) === true;
    return (
      (TAKES_LIST.test(name) && !!first && isEmpty(first, steps - 1)) ||
      namesEmptyFile(x, 2) === true
    );
  }

  /** Whether a call has nothing to call a function for: `cases.map(…)`,
   * `it.each(rows)('…', …)`, `runAll([], ask)`. */
  const isIdleCall = oncePer(
    (call: ts.CallExpression | ts.NewExpression): boolean => {
      const { expression: callee, arguments: args = [] } = call;
      if (
        ts.isPropertyAccessExpression(callee) &&
        FOR_EACH.test(callee.name.text)
      )
        return isEmpty(callee.expression);
      const isEach =
        ts.isCallExpression(callee) &&
        /\.(?:each|for)$/.test(callee.expression.getText());
      const rows = isEach ? callee.arguments : args;
      // `expect(all).toEqual([])` and `assert.deepEqual(failed, [])` go over
      // nothing themselves.
      const isAlone =
        (!isEach && args.length === 1) || /^assert\b/.test(callee.getText());
      return rows.some((a) =>
        ts.isObjectLiteralExpression(a)
          ? a.properties.length > 1 &&
            a.properties.some(
              (p) =>
                ts.isPropertyAssignment(p) &&
                HOLDS_CASES.test(p.name.getText()) &&
                isEmpty(p.initializer)
            )
          : !isAlone && isEmpty(a)
      );
    }
  );
  /** Whether a loop has nothing to go over: also `i < cases.length`. */
  const isIdleLoop = oncePer((loop: ts.IterationStatement): boolean => {
    if (ts.isForOfStatement(loop)) return isEmpty(loop.expression);
    const ends = ts.isForStatement(loop) ? loop.condition : undefined;
    const length = ends && ts.isBinaryExpression(ends) ? ends.right : undefined;
    return (
      !!length &&
      ts.isPropertyAccessExpression(length) &&
      length.name.text === 'length' &&
      isEmpty(length.expression)
    );
  });
  const isIdle = (n: ts.Node): boolean => {
    if (ts.isIterationStatement(n, false)) return isIdleLoop(n);
    return (ts.isCallExpression(n) || ts.isNewExpression(n)) && isIdleCall(n);
  };
  /** Whether something in a file goes over a list with nothing in it. */
  const hasIdle = oncePer((sf: ts.SourceFile): boolean => {
    const some = (n: ts.Node): boolean =>
      isIdle(n) || (ts.forEachChild(n, some) ?? false);
    return some(sf);
  });
  return { isIdle, hasIdle };
}
