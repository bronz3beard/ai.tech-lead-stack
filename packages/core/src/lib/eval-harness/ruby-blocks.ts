/**
 * Ruby: every block as in the languages with braces, where the statement keeps
 * `{}` and what the block runs stands in it. `answers.each { |a| puts a }` gives
 * `answers.each {}` and in it `|a| puts a`; so does `answers.each do |a|`. Pure.
 */
import {
  type Code,
  closing,
  type Fn,
  split,
  type Statement,
} from './language-statements';

/** No person writes more of them in one another on one line. */
const MAX_DEPTH = 20;
/** The start of a block, but not of a hash: `render({ q: q })`, `return { … }`. */
const BLOCK = /(?<=[\w)\]?!]\s?)(?<!\breturn\s)\{/g;
/** What starts a block of more lines. */
const OPENS = /\s*(?:\bdo|(?<=[\w)\]?!]\s?)\{)\s*(\|[^|]*\|)?\s*$/;

/** A statement on one line without its blocks, and what they run. */
function partsOf(text: string): [string, string[]] {
  const left: string[] = [];
  const inner: string[] = [];
  let from = 0;
  for (const { index } of text.matchAll(BLOCK)) {
    if (index < from) continue;
    const to = closing(text, index);
    inner.push(...split(text.slice(index + 1, to), ';').filter(Boolean));
    left.push(text.slice(from, index));
    from = to + 1;
  }
  return [[...left, text.slice(from)].join('{}'), inner];
}

/** All that stood in one statement has the place of that statement. */
export function withBlocks(code: Code): Code {
  if (code.syntax !== 'ruby') return code;
  const statements: Statement[] = [];
  const places = new Map<number, number>([[-1, -1]]);
  const add = (s: Statement, parent: number, depth: number): number => {
    const [text, inner] = depth < MAX_DEPTH ? partsOf(s.text) : [s.text, []];
    const i = statements.push({ ...s, text, parent, last: 0 }) - 1;
    for (const part of inner) add({ ...s, text: part }, i, depth + 1);
    return i;
  };
  let params = '';
  for (const [i, s] of code.statements.entries()) {
    const opens = s.last > i ? OPENS.exec(s.text) : null;
    const text = `${params}${opens ? `${s.text.slice(0, opens.index)} {}` : s.text}`;
    params = opens?.[1] ? `${opens[1]} ` : '';
    places.set(i, add({ ...s, text }, places.get(s.parent)!, 0));
  }
  for (let i = statements.length - 1; i >= 0; i--) {
    const s = statements[i];
    s.last = Math.max(s.last, i);
    const outer = statements[s.parent];
    if (outer) outer.last = Math.max(outer.last, s.last);
  }
  const moved = (fn: Fn): Fn => ({ ...fn, index: places.get(fn.index)! });
  return {
    ...code,
    statements,
    heads: new Map(
      [...code.heads].map(([i, fn]) => [places.get(i)!, moved(fn)])
    ),
    named: new Map(
      [...code.named].map(([name, all]) => [name, all.map(moved)])
    ),
  };
}
