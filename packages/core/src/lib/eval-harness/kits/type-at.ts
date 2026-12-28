/** The type in Java, Kotlin or C# that holds a line of its file. Pure. */
import path from 'node:path';

import type { Lexed } from '../lex';

export interface HoldingType {
  /** As the file says it, `companion object` too. */
  kind: string;
  name: string;
  /** The type around it. */
  outer: HoldingType | null;
}

const NAME = '[\\p{L}_][\\p{L}\\p{N}_]*';
/** A brace, a sign that ends a statement, or a word that declares something. No
 * type stands after `:`, `,` or a dot, as in `where T : class`. */
const partsOf = (types: string) =>
  new RegExp(
    `[(){};]|(?<![.:,]\\s{0,9})\\b(?:(companion)\\s+object\\b(?:[ \\t]+(${NAME}))?|(${types})\\s+(?!(?:class|struct)\\b)(${NAME})|(?:fun|val|var)\\b)`,
    'gu'
  );
// In C#, `object` is the type of a value.
const KOTLIN = partsOf('class|interface|object');
const OTHERS = partsOf('class|interface|record|enum|struct');

/** The innermost type around the line, or one that opens on it. Null for a line
 * in no type. */
export function typeAt({
  file,
  lexed: { code, lineAt },
  line,
}: {
  file: string;
  lexed: Pick<Lexed, 'code' | 'lineAt'>;
  line: number;
}): HoldingType | null {
  const open: (HoldingType | null)[] = [];
  let inner: HoldingType | null = null;
  // Declared, and its brace is still to come. What stands in parentheses, such as
  // the parameters of a class, is not that brace.
  let next: Pick<HoldingType, 'kind' | 'name'> | null = null;
  let inParentheses = 0;
  let found: HoldingType | null = null;
  const parts = path.posix.extname(file) === '.kt' ? KOTLIN : OTHERS;
  for (const m of code.matchAll(parts)) {
    const [part, companion, own = 'Companion', kind, name] = m;
    const at = lineAt(m.index);
    if (at > line) break;
    const type: HoldingType | null =
      part === '{' && next && !inParentheses ? { ...next, outer: inner } : null;
    if (part === '(') inParentheses += 1;
    else if (part === ')') inParentheses -= 1;
    else if (part === '{') {
      open.push(type);
      inner = type ?? inner;
    } else if (part === '}') {
      const closed = open.pop();
      if (closed) inner = closed.outer;
    }
    if (!inParentheses && part !== ')')
      next = companion
        ? { kind: companion, name: own }
        : kind
          ? { kind, name }
          : null;
    if (at < line || type) found = inner;
  }
  return found;
}

/** `Shop.Client` for a class in another one. */
export function fullNameOf(type: HoldingType): string {
  const names: string[] = [];
  for (let t: HoldingType | null = type; t; t = t.outer) names.push(t.name);
  return names.reverse().join('.');
}
