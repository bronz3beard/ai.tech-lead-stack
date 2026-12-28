/**
 * Whether a function of the product leaves before the AI call because of what a
 * Python test gives it: `if not text: return ""` for an empty text. It is read
 * with the values that are surely nothing; what cannot be told counts as one
 * that lets it go on. Pure.
 */
import type { Line } from './python-blocks';
import { nodeOf } from './python-called';
import { DEF, type pythonFilled, type Values } from './python-filled';
import { anyNamed } from './python-names';
import {
  cutAt,
  insideOf,
  type Nothing,
  piecesOf,
  readNothing,
} from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import {
  type Found,
  namesIn,
  type Piece,
  type Statement,
  type Use,
} from './python-uses';

interface State {
  part: Part;
  values: Values;
}

/** `self.assertRaises(ValueError, ask, "")` */
/** `return text and ask(text)` */
const START = /^\s*(?:return|yield|await|\w+\s*=(?!=))\s*/;
/** The characters of functions that are read, each with other values. */
const MAX_SIZE = 10_000_000;

export function pythonGuards({
  parts: names,
  filled: { filled },
  leads,
  isCallAt,
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
  /** The names that may lead to an AI call. */
  leads: ReadonlySet<string>;
  /** Whether there is an AI call in a line. */
  isCallAt: (part: Part, line: Line) => boolean;
}) {
  let left = MAX_SIZE;
  /** What the parameters of a function hold when they are not given. */
  const defaultsOf = oncePer((part: Part): Values => {
    const head = part.lines.find((l) => DEF.test(l.text));
    const text = head ? filled(part, head) : '()';
    const read = readNothing(() => null);
    return new Map(
      piecesOf(insideOf(text, text.indexOf('(')))
        .map((piece) => piece.split(/=(?!=)([\s\S]*)/))
        .filter(([name]) => /^\s*\w+\s*$/.test(name))
        .filter(([name]) => !/^\s*(?:self|cls)\s*$/.test(name))
        .map(([name, value]) => [
          name.trim(),
          value === undefined ? null : read.valueOf(value),
        ])
    );
  });
  /** What a function gets from the call at the start of some code. */
  const readCall = (
    code: string,
    valueOf: (code: string) => Nothing
  ): ((part: Part) => Values) => {
    const pieces = piecesOf(insideOf(code, code.indexOf('(')));
    if (pieces.some((piece) => /^\s*\*/.test(piece))) return () => new Map();
    const given = pieces.map((piece) => {
      const [key, name] = /^\s*(\w+)\s*=(?!=)/.exec(piece) ?? [''];
      return { name, value: valueOf(piece.slice(key.length)) };
    });
    return (part) => {
      const values = new Map(defaultsOf(part));
      const all = [...values.keys()];
      for (const [i, { name = all[i], value }] of given.entries())
        if (name) values.set(name, value);
      return values;
    };
  };
  const readFor = ({ values }: State) =>
    readNothing((name) => values.get(name) ?? null);
  const doesLead = (part: Part, use: Use): boolean => {
    if (!use.isUsed && !use.isCalled) return false;
    const { parts, chain } = names.partsFor(part, use);
    const runs = parts.flatMap((p) =>
      p.kind === 'class' ? names.memberOf(p, '__init__') : [p]
    );
    return (
      runs.some((p) => leads.has(nodeOf(p))) ||
      (chain.length > 0 && leads.has(anyNamed(chain.at(-1)!)))
    );
  };
  const foundIn = oncePer((line: Line) => namesIn(line.text));
  const isWay = (part: Part, line: Line) =>
    isCallAt(part, line) || foundIn(line).some((f) => doesLead(part, f.use));
  const leading = new Map<Statement, boolean>();
  /** Whether something in these statements may lead to the call. */
  const leadsIn = (part: Part, body: readonly Statement[]): boolean =>
    body.some((s) => {
      if (!leading.has(s))
        leading.set(s, isWay(part, s.line) || leadsIn(part, s.body));
      return leading.get(s)!;
    });

  /** Whether a condition in the line itself leaves a use out. */
  const isLeftOut = (
    text: string,
    { piece, use, end }: Found,
    state: State
  ) => {
    const { truthOf } = readFor(state);
    const cut = (code: string, word: string) =>
      cutAt(code, new RegExp(`\\s${word}\\s`));
    let [from, to] = [use.at, end];
    for (let p: Piece | null = piece; p; p = p.outer?.piece ?? null) {
      left -= p.to - p.from;
      if (left < 0) return false;
      const before = text.slice(p.from, from).replace(START, '');
      const after = text.slice(to, p.to);
      // `ask(text) if text else ""`, `"" if not text else ask(text)`
      const then = cut(cut(after, 'if')?.[1] ?? '', 'else')?.[0];
      const other = cut(cut(before, 'if')?.[1] ?? '', 'else');
      // `text and ask(text)`, `ask(t) for t in texts`
      const first = /\sand\s*$/.test(before.slice(-20)) && before;
      const loop = cut(cut(after, 'for')?.[1] ?? '', 'in')?.[1];
      if (
        (then && truthOf(then) === false) ||
        (other && truthOf(other[0]) === true) ||
        (first &&
          truthOf(first.slice(0, first.lastIndexOf('and'))) === false) ||
        (loop && truthOf(cut(loop, 'if')?.[0] ?? loop) === false)
      )
        return true;
      if (p.outer) [from, to] = [p.outer.from, p.outer.to];
    }
    return false;
  };

  return { isWay, leadsIn, readCall, isLeftOut };
}
