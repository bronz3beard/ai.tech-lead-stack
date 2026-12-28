/**
 * Hosts that the code names and does not call: compared, looked up, shown in a
 * page, or one of a plain list (allowed or blocked hosts). One of a list counts
 * only when the file also has a path to call on it. Pure.
 */
import ts from 'typescript';

/** A host without a path. */
export const isBare = (text: string) =>
  !/^[^/?#]+[/?#]./.test(text.trim().replace(/^https?:\/\//, ''));

/** One of a plain list, and not the value of a pair (`[['openai', '…']]`). */
export const isListed = (n: ts.Node) =>
  ts.isArrayLiteralExpression(n.parent) &&
  (n.parent.elements[0] === n || !ts.isArrayLiteralExpression(n.parent.parent));

/** Questions to a text or a set, about a host. */
const ASKS = new Set(['has', 'includes', 'indexOf', 'startsWith', 'endsWith']);
const COMPARES = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);

/** Whether the code at `n` calls nothing with that text: it compares it, looks
 * it up, or shows it in an element of the page. */
export function isOnlyNamed(n: ts.Node): boolean {
  const p = n.parent;
  if (ts.isBinaryExpression(p)) return COMPARES.has(p.operatorToken.kind);
  if (ts.isCallExpression(p))
    return (
      ts.isPropertyAccessExpression(p.expression) &&
      ASKS.has(p.expression.name.text)
    );
  if (ts.isJsxExpression(p)) return isOnlyNamed(p);
  if (ts.isJsxAttribute(p))
    return /^[a-z][^.]*$/.test(p.parent.parent.tagName.getText());
  return (
    (ts.isPropertyAssignment(p) && p.name === n) ||
    ts.isElementAccessExpression(p) ||
    ts.isCaseClause(p) ||
    ts.isLiteralTypeNode(p)
  );
}

/** For each host, the bracket that is open around it, by its place. */
export function bracketsAround(code: string, found: readonly { at: number }[]) {
  const out = new Map<number, number>();
  const open: number[] = [];
  let i = 0;
  for (const { at } of found) {
    for (; i < at; i++)
      if ('([{'.includes(code[i])) open.push(i);
      else if (')]}'.includes(code[i])) {
        const last = '([{'[')]}'.indexOf(code[i])];
        if (code[open.at(-1) ?? -1] === last) open.pop();
      }
    out.set(at, open.at(-1) ?? -1);
  }
  return out;
}

/** The same two questions for a string of a file that is not parsed. */
export function useIn({
  code,
  at,
  end,
  bracket,
}: {
  code: string;
  at: number;
  end: number;
  bracket: number;
}) {
  const before = code
    .slice(Math.max(0, at - 300), at)
    .replace(/[\w@$#]{0,2}["'`]+$/, '');
  const after = code.slice(end, end + 300).replace(/^["'`]+/, '');
  const isKey = /[{,]\s*$/.test(before) && /^\s*(?::(?!:)|=>)/.test(after);
  const outside = code.slice(Math.max(0, bracket - 80), Math.max(0, bracket));
  // `{ { "openai", "https://…" } }`: the value of a pair, not one of a list.
  const isValue = /[[{,]\s*$/.test(outside) && /,\s*$/.test(before);
  const isTuple =
    code[bracket] === '(' &&
    /(?:^|[^\w\s)\]>]|\bin|\breturn)\s*$/.test(outside) &&
    (/,\s*$/.test(before) || /^\s*,/.test(after));
  return {
    isOnlyNamed:
      isKey || /(?:[=!]=|\bcase)\s*$/.test(before) || /^\s*[=!]=/.test(after),
    isListed:
      !isValue &&
      ('[{'.includes(code[bracket] ?? '-') || isTuple) &&
      /[[{(,]\s*$/.test(before) &&
      /^\s*[,\])}]/.test(after),
  };
}
