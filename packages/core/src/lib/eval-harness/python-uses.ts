/**
 * What the lines of a Python block use: which of them surely run, and which
 * names they call or give to something that may call them. Pure.
 */
import { kept } from './language-expressions';
import { LEAVES, mayNotRun, SHOWS } from './language-ways';
import type { Line } from './python-blocks';

/** What runs whenever a block does. */
export interface Flow {
  lines: Line[];
  /** Of each of these lists, one flow runs. */
  ways: Flow[][];
}
/** A statement with those that stand in it. */
export interface Statement {
  /** `if` of `if a:`; empty for one that holds no others. */
  word: string;
  line: Line;
  body: Statement[];
}

const HOLDS =
  /^\s*(?:async\s+)?(for|while|with|try|finally|if|elif|else|except|match|case)\b/;
/** Where a sign outside of brackets stands; the end when there is none. */
export function nextSign(text: string, from: number, signs: string): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (depth === 0 && signs.includes(c)) return i;
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
  }
  return text.length;
}
/** The word of a line that holds others, and what stands behind its `:`, as in
 * `if not key: return`. */
export function splitLine(line: Line): { word: string; parts: Line[] } {
  const { at, text } = line;
  const word = HOLDS.exec(text)?.[1] ?? '';
  const end = word ? nextSign(text, 0, ':') + 1 : 0;
  if (end === 0 || end > text.length) return { word: '', parts: [line] };
  if (!/\S/.test(text.slice(end))) return { word, parts: [line] };
  const rest = { at: at + end, text: text.slice(end) };
  return { word, parts: [{ at, text: text.slice(0, end) }, rest] };
}
/** Python itself takes no more blocks inside each other. */
const MAX_OPEN = 100;
export function treeOf(lines: readonly Line[]): Statement[] {
  const root: Statement[] = [];
  const open = [{ indent: -1, body: root }];
  for (const line of lines) {
    const indent = line.text.search(/\S/);
    while (open.length > 1 && open.at(-1)!.indent >= indent) open.pop();
    const { word, parts } = splitLine(line);
    const own: Statement = { word, line: parts[0], body: [] };
    open.at(-1)!.body.push(own);
    if (!word) continue;
    if (parts[1]) own.body.push({ word: '', line: parts[1], body: [] });
    if (open.length <= MAX_OPEN) open.push({ indent, body: own.body });
  }
  return root;
}

/** Ends with the first line that gives an error; the test goes on behind it. */
const STOPS = /\b(?:raises|assertRaises\w*|suppress)\s*\(/;
const LEAVES_TEST =
  /(?<![.\w])raise\b|\b(?:_exit|quit|skip|skipTest|importorskip)\s*\(/;
/** `pytest.skip("no key")`: a test may leave so, and a live one goes on when
 * its setting is there. */
const NEEDS_MODULE = /\bimportorskip\s*\(/;
const LEAVES_ROUND = /(?<![.\w])(?:break|continue)\b/;
/** `raise …`, `sys.exit(1)` and `sys.exit("no key")` */
const FAILS = /(?<![.\w])raise\b|\b_?exit\s*\(\s*(?:[1-9]|[a-zA-Z]{0,2}["'])/;
const MAIN = /^\s*if\s+__name__\s*==/;
/** More ways out of one block no person wrote. */
const MAX_WAYS_OUT = 100;

/** How a block may end early: with an error, only for this round of a loop, or
 * for the whole function. */
type End = 'error' | 'round' | 'all' | null;
interface Read {
  flow: Flow;
  end: End;
}
const newFlow = (): Flow => ({ lines: [], ways: [] });

/** How to read what runs: a `test` runs by itself; an `eval` is started by a
 * person, who sees an error; a `live` one runs with all that it waits for, such
 * as a key. */
export type Mode = 'test' | 'eval' | 'live';

/** What surely runs of some lines. In an eval a branch that ends the run with an
 * error counts for nothing; in a live test no branch that leaves it does. */
export function flowOf(lines: readonly Line[], mode: Mode): Flow {
  const endOf = (text: string): End => {
    if (mode !== 'test' && FAILS.test(text)) return 'error';
    if (LEAVES_ROUND.test(text)) return 'round';
    if (mode === 'live' && NEEDS_MODULE.test(text)) return null;
    if (!LEAVES.test(text) && !LEAVES_TEST.test(text)) return null;
    return mode === 'live' ? 'error' : 'all';
  };
  const read = (body: readonly Statement[]): Read => {
    const flow = newFlow();
    let now = flow;
    let end: End = null;
    let waysOut = 0;
    for (let i = 0; i < body.length; i++) {
      const { word, line, body: inside } = body[i];
      now.lines.push(line);
      if (!word) {
        const own = endOf(line.text);
        if (own) return { flow, end: end === 'all' ? end : own };
        continue;
      }
      /** The blocks that surely run, and those of which at most one does. */
      const plain: Read[] = [];
      const some: Read[] = [];
      let isOneRun = false;
      if (word === 'match') {
        some.push(...inside.map((c) => read(c.body)));
        isOneRun = inside.some((c) => /^\s*case\s+_\s*:/.test(c.line.text));
      } else if (word === 'if' && !MAIN.test(line.text)) {
        const own = read(inside);
        (mode === 'live' && !own.end ? plain : some).push(own);
      } else if (word === 'with' && STOPS.test(line.text)) {
        now.ways.push([read(inside.slice(0, 1)).flow]);
        continue;
      } else plain.push(read(inside));
      while (/^(?:elif|else|except|finally)$/.test(body[i + 1]?.word)) {
        const next = body[++i];
        (next.word === 'finally' ? plain : some).push(read(next.body));
        isOneRun ||= word === 'if' && next.word === 'else';
      }
      for (const { flow: own } of plain) now.ways.push([own]);
      const ends = plain.flatMap((p) =>
        p.end === 'round' && /^(?:for|while)$/.test(word) ? [] : (p.end ?? [])
      );
      const seen = some.filter((s) => s.end !== 'error');
      if (isOneRun) now.ways.push(seen.map((s) => s.flow));
      const out = seen.filter((s) => s.end);
      for (const e of [...ends, ...out.map((s) => s.end)])
        if (end !== 'all') end = e;
      if (ends.length > 0 || waysOut++ > MAX_WAYS_OUT) return { flow, end };
      if (out.length === 0) continue;
      // Behind it goes on only what did not leave.
      const rest = newFlow();
      now.ways.push([...out.map((s) => s.flow), rest]);
      now = rest;
    }
    return { flow, end };
  };
  return read(treeOf(lines)).flow;
}

/** A name that a line uses, with what it asks of it: `a.b.c`. Without a `root`
 * it asks that of the result of something: `f().c`. */
export interface Use {
  root: string;
  chain: string[];
  /** `f` for `f().c` */
  owner?: string;
  isCalled: boolean;
  /** Whether it is called, or given to something that may call it; otherwise the
   * line only reads it: `a.b == 1`. */
  isUsed: boolean;
  /** The innermost call that gets it, and where that starts. In `a["b"].c(d)`
   * the call is of `.c`, and its `owner` is `a`. */
  within: {
    name: string;
    at: number;
    owner?: string;
    /** The one around that call. */
    within: Use['within'];
  } | null;
  at: number;
}

const blank = (text: string) => ' '.repeat(text.length);
const DEF = /^\s*(?:async\s+)?def\s+\w+\s*(?:\[[^\]]{0,500}\]\s*)?\(/;
const TYPED = /^\s*(?!(?:else|try|finally)\b)[\w.]+\s*:(?!=)/;
/** Gives a value, not only a type: `Annotated[Asker, Depends(get_asker)]`. */
const DEPENDS = /\b(?:Depends|Security)\s*\(/;

/** A line without the types in it, and the parameters of the function that
 * starts there. Each sign keeps its place. */
export function withoutTypes(text: string): {
  text: string;
  parameters: string[];
} {
  const parameters: string[] = [];
  let out = '';
  /** Takes out what stands before `to`. */
  const drop = (to: number) => {
    const type = text.slice(out.length, to);
    out += DEPENDS.test(type) ? type : blank(type);
  };
  const keep = (to: number) => void (out += text.slice(out.length, to));
  const head = DEF.exec(text)?.[0];
  if (!head) {
    keep(TYPED.exec(text)?.[0].length ?? text.length);
    drop(nextSign(text, out.length, '='));
    keep(text.length);
    return { text: out, parameters };
  }
  drop(head.length - 1);
  keep(head.length);
  while (out.length < text.length && text[out.length - 1] !== ')') {
    const nameEnd = nextSign(text, out.length, ':=,)');
    const name = /\w+/.exec(text.slice(out.length, nameEnd))?.[0];
    if (name) parameters.push(name);
    keep(nameEnd);
    if (text[nameEnd] === ':') drop(nextSign(text, nameEnd, '=,)'));
    keep(nextSign(text, out.length, ',)') + 1);
  }
  drop(nextSign(text, out.length, ':'));
  keep(text.length);
  return { text: out, parameters };
}

const TOKEN =
  /(?<!\w)(\.\s*)?([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)|[()[\]{},]/g;
/** No function: `return (a)`. */
const KEYWORD =
  /^(?:and|as|assert|await|del|elif|else|for|from|if|import|in|is|lambda|not|or|raise|return|while|with|yield)$/;
/** Gives on what stands behind it: `return ask`, `for f in [ask]`. */
const GIVES = /^\s*(?:return|yield|await|(?:async\s+)?(?:with|for))\b|^\s*@/;
const SETS = /^[^=(!<>]*[^=(!<>]=(?!=)/;
/** Only looks at what it gets, or makes a stand-in for it. */
const LOOKS =
  /(?:^|\.)(?:isinstance|issubclass|callable|hasattr|[gs]etattr|delattr|setitem|type|id|len|repr|str|bool|dir|vars|cast|signature|getsource|iscoroutinefunction|\w*Mock|create_autospec)$|\bpatch\b/;
const ASKS_FIRST = /(?<![.\w])(?:and|or|else|if)\b/;
/** With more, or longer ones, a line with a condition counts as one that may not
 * run. */
const MAX_USES = 50;
const MAX_TEXT = 10_000;
const MAX_DEPTH = 60;
const MAX_CHAIN = 20;

/** A piece of a line between two commas or brackets. */
export interface Piece {
  from: number;
  to: number;
  /** What it is in, and the place of its brackets there. */
  outer: { piece: Piece; from: number; to: number } | null;
  /** The innermost call around it. */
  within: Use['within'];
  depth: number;
}
export interface Found {
  use: Use;
  piece: Piece;
  /** Behind it, and behind the call of it. */
  end: number;
}

/** What ends right before a place. */
interface Before {
  end: number;
  name: Found | null;
  /** Whether it can be called. */
  isValue: boolean;
  owner?: string;
}

/** What stands before and behind a use in its line, without what else is in the
 * brackets around it, and the calls that get it, the innermost first; null when
 * no person wrote it so. */
export function around(text: string, { piece, use, end }: Found) {
  if (piece.depth > MAX_DEPTH) return null;
  let [before, after] = ['', ''];
  let [from, to] = [use.at, end];
  const calls = new Set<NonNullable<Use['within']>>();
  for (let p: Piece | null = piece; p; p = p.outer?.piece ?? null) {
    if (before.length + after.length + p.to - p.from > MAX_TEXT) return null;
    before = text.slice(p.from, from) + before;
    after += text.slice(to, p.to);
    if (p.within) calls.add(p.within);
    if (p.outer) [from, to] = [p.outer.from, p.outer.to];
  }
  return { before, after, calls: [...calls] };
}
/** `a for a in` before a list. */
const IN_LOOP = /\bfor\s[\w\s,()*]{1,300}\sin\s+$/;
/** Whether a condition stands above or behind a use, in the line itself. */
function mayStop(text: string, found: Found): boolean {
  const own = around(text, found);
  if (!own) return true;
  const { piece, use, end } = found;
  const before = text.slice(Math.max(0, use.at - 310), use.at);
  // `a for a in answers() if a`: it asks for what the list gives.
  const isList = /\sin\s+$/.test(before.slice(-20)) && IN_LOOP.test(before);
  const after = isList ? own.after.slice(piece.to - end) : own.after;
  return mayNotRun({ ...own, after });
}

/** The names in a line without types (`withoutTypes`). */
export const namesIn = kept<readonly Found[]>(readNames);
function readNames(text: string): Found[] {
  const size = text.length;
  let piece: Piece = { from: 0, to: size, outer: null, within: null, depth: 0 };
  const open: { inside: Piece; name: Found | null }[] = [];
  const found: Found[] = [];
  let last: Before | null = null;
  const gives = GIVES.test(text);
  const target = gives ? 0 : (SETS.exec(text)?.[0].length ?? size);
  for (const m of text.matchAll(TOKEN)) {
    const [sign, dot, words] = m;
    const at = m.index;
    const end = at + sign.length;
    const before: Before | null =
      last && !/\S/.test(text.slice(last.end, at)) ? last : null;
    if (words) {
      const chain = words.split(/\s*\.\s*/).slice(0, MAX_CHAIN);
      const root = dot ? '' : chain.shift()!;
      // `RUNNERS["a"].run(…)`
      if (dot && before?.name) before.name.use.isUsed = true;
      const { within } = piece;
      const isUsed = within !== null || at >= target;
      const use: Use = { root, chain, isCalled: false, isUsed, within, at };
      if (dot) use.owner = before?.owner;
      const name: Found = { use, piece, end };
      const isValue = !KEYWORD.test(root);
      if (isValue) found.push(name);
      last = { end, name, isValue };
    } else if (sign === ',') {
      // Without brackets it stays one piece: `if a, b:`.
      if (piece.outer) {
        piece.to = at;
        piece = { ...piece, from: end, to: size };
      }
      last = null;
    } else if ('([{'.includes(sign)) {
      const name = before?.isValue ? before.name : null;
      const isCall = sign === '(' && !!before?.isValue;
      if (isCall && name) name.use.isCalled = true;
      // `ask("q")("a")`
      else if (isCall) {
        const { within } = piece;
        const own = { root: '', chain: ['__call__'], within, at };
        found.push({
          use: { ...own, isCalled: true, isUsed: true },
          piece,
          end,
        });
      }
      const { root, chain } = name?.use ?? { root: '', chain: [] };
      piece = {
        from: end,
        to: size,
        outer: { piece, from: name?.use.at ?? at, to: size },
        within: isCall
          ? {
              name: [root, ...chain].join('.'),
              at,
              owner: name ? name.use.owner : before?.owner,
              within: piece.within,
            }
          : piece.within,
        depth: piece.depth + 1,
      };
      open.push({ inside: piece, name });
      last = null;
    } else {
      piece.to = at;
      const { inside, name } = open.pop() ?? {};
      if (!inside?.outer) continue;
      inside.outer.to = end;
      piece = inside.outer.piece;
      if (name) name.end = end;
      last = { end, name: sign === ']' ? name! : null, isValue: true };
      if (name?.use.chain.length === 0) last.owner = name.use.root;
    }
  }
  return found;
}

/** Reads a line without its types. With `isSure`, what a condition in the line
 * may leave out does not count. A call to a function here (`isOwn`) may call
 * what it gets, whatever its name says. */
export function usesIn({
  text,
  isSure,
  isOwn,
}: {
  text: string;
  isSure: boolean;
  isOwn: (name: string) => boolean;
}): Use[] {
  const found = namesIn(text);
  const hasCondition = isSure && ASKS_FIRST.test(text);
  if (hasCondition && found.length > MAX_USES) return [];
  const uses: Use[] = [];
  for (const name of found) {
    const { use, end } = name;
    const { chain, isCalled, isUsed, within } = use;
    // `run(ask=fake)` names a parameter.
    const isParameter =
      !isCalled &&
      chain.length === 0 &&
      /^\s?=(?!=)/.test(text.slice(end, end + 3));
    if (isParameter || (hasCondition && mayStop(text, name))) continue;
    const isShown =
      within !== null &&
      (LOOKS.test(within.name) ||
        (SHOWS.test(within.name) &&
          !/raises/i.test(within.name) &&
          !isOwn(within.name)));
    uses.push({ ...use, isUsed: isCalled || (isUsed && !isShown) });
  }
  return uses;
}
