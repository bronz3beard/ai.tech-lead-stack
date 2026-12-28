/**
 * The statements of a Python function as they are read with values: without
 * types, and with only the blanks of the texts in them as they are. Pure.
 */
import type { Line } from './python-blocks';
import type { Nothing } from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import { nextSign, type Statement, treeOf, withoutTypes } from './python-uses';

/** What each name of a function holds. */
export type Values = Map<string, Nothing>;

export const DEF = /^\s*(?:async\s+)?def\b/;
export const SETS = /^\s*(\w+)\s*(?::\s*)?=(?!=)([\s\S]*)$/;
export const NAME = /(?<![.\w])\w+(?![.\w])/g;
/** `texts.append(text)`, `texts[0] = text` */
export const FILLS =
  /(?<![.\w])(\w+)\s*(?:\.\s*(?:append|appendleft|extend|insert|add|update|setdefault|put|put_nowait)\s*\(|\[[^\]]*\]\s*=(?!=))/g;
/** `[]`, `deque()` */
export const MAKES = /^\s*(?:[[{]|\w+\()/;
/** `fill(texts)` */
export const CALLS = /^\s*(?:await\s+)?[\w.]+\s*\(/;
/** `if text:`, `for text in texts:` */
export const CONDITION = /^\s*(?:if|elif|while)\b([\s\S]*):\s*$/;
export const LOOP = /^\s*(?:async\s+)?for\s([\s\S]*?)\sin\s([\s\S]*):\s*$/;

export function pythonFilled(names: ReturnType<typeof pythonParts>) {
  const filledAt = new Map<Line, string>();
  /** A line without its types; its texts have an `x` for each sign but a blank. */
  const filled = (part: Part, line: Line): string => {
    if (!filledAt.has(line)) filledAt.set(line, fill(part, line));
    return filledAt.get(line)!;
  };
  const fill = (part: Part, { at, text }: Line): string => {
    const code = withoutTypes(names.codeOf(part, { at, text })).text;
    let out = '';
    for (const s of names.textsIn(part, { at, text })) {
      const own = code.slice(s.at - at, s.end - at);
      const isBlank = !/\S/.test(s.text.replace(/\\[nrt]/g, ''));
      const isType = !/["']/.test(code[s.at - at - 1] ?? '');
      if (isBlank || isType || /\S/.test(own)) continue;
      const isWhole = s.text.length === own.length;
      out += code.slice(out.length, s.at - at);
      out += (isWhole ? s.text : own).replace(isWhole ? /\S/g : /[^]/g, 'x');
    }
    return out + code.slice(out.length);
  };
  const bodyOf = oncePer((part: Part): Statement[] =>
    treeOf(
      part.lines
        .filter((l) => !/^\s*@/.test(l.text))
        .map((l) => {
          const text = filled(part, l);
          const from = DEF.test(text) ? nextSign(text, 0, ':') + 1 : 0;
          return { at: l.at + from, text: text.slice(from) };
        })
        .filter((l) => /\S/.test(l.text))
    )
  );
  return { filled, bodyOf };
}
