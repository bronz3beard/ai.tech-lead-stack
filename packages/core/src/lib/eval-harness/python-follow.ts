/**
 * Follows something by name through the lines of a Python test or eval and its
 * helpers, whatever their conditions: the answer of the model, or a stand-in for
 * it. It goes on through names, lists, members, results of functions, fixtures
 * and parameters. Pure.
 */
import type { Block, Line } from './python-blocks';
import { IMPORT } from './python-names';
import { piecesOf } from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import {
  around,
  type Found,
  namesIn,
  nextSign,
  splitLine,
  withoutTypes,
} from './python-uses';

const DEF = /^\s*(?:async\s+)?def\b/;
export const SELF = /^(?:self|cls)$/;
const RETURNS = /^\s*(?:return|yield)\b|=\s{0,9}yield\b/;
export const TARGETS = /^[^=(!<>]*[^=(!<>]=(?!=)/;
const LOOP = /(?<![.\w])for\s+([\w\s,()*]{1,300}?)\sin\b/g;
/** `for a in answers:`, `with open(…) as a:` behind it. */
const GOES_OVER = /^[\w\s,()]*\bin\s+(\w+)\s*:|\bas\s+(\w+)/;
export const ADDS = /^(?:append|add|put|put_nowait|extend|update)$/;
/** `want: str = ""` in a class */
const FIELD = /^\s*(\w+)\s*(?::|=(?!=))/;
/** The class of a test, without its name. */
const OWN_CLASS = /\btype\(self\)|\bself\.__class__\b/g;

/** More names in one line no person wrote. */
const MAX_NAMES = 50;

export interface Statement {
  line: Line;
  /** `if` of `if a:` */
  word: string;
  found: Found[];
  /** Of the function that starts here. */
  parameters: string[] | null;
}
/** A call by its name, and where its bracket opens. */
export interface Call {
  name: string;
  at: number;
}
/** Where what is followed stands. */
export interface Place extends Statement {
  part: Part;
  own: Found;
  before: string;
  after: string;
  calls: (Call & { owner?: string })[];
  /** What gets it: `a.b` of `a.b = …`. */
  target: string;
}

export interface Followed {
  /** What runs of the test or the eval. */
  own: Iterable<Part>;
  fixtures: ReadonlyMap<string, readonly Part[]>;
  /** Whether a function, class or value gives what is followed. */
  isSource: (part: Part) => boolean;
  /** The members that give it. */
  members?: Iterable<string>;
  /** Whether an object of the test that has it counts as it: `self.a = …`. */
  ofObjects?: boolean;
  /** How many characters it may still read. */
  effort: { left: number };
  endsAt?: (place: Place) => boolean;
  /** Null for a call that it is followed into. */
  endsIn: (place: Place, call: Call, called: readonly Part[]) => boolean | null;
}

/** Which argument of a call stands at a place, and where it starts. */
function argumentAt({
  text,
  call,
  at,
}: {
  text: string;
  /** Where the bracket of the call opens. */
  call: number;
  at: number;
}) {
  let [from, index] = [call + 1, 0];
  for (let end; (end = nextSign(text, from, ',)')) < at; from = end + 1)
    index++;
  return { from, index };
}
/** The names of the loops in a line that hold what stands in their lists: `got`
 * for `answers` in `for i, (want, got) in enumerate(zip(wants, answers))`. */
function namesOver({ line: { text }, own, before, calls }: Place): string[] {
  const at = own.use.at;
  return [...before.matchAll(LOOP)].flatMap(([loop, targets]) => {
    const from = text.lastIndexOf(loop, at) + loop.length;
    let list = targets.trim();
    for (const { name, at: call } of calls
      .filter((c) => c.at > from)
      .reverse()) {
      const isZip = name === 'zip';
      if (!isZip && name !== 'enumerate') continue;
      const isWhole =
        list[0] === '(' && nextSign(list, 1, ')') === list.length - 1;
      const all = piecesOf(isWhole ? list.slice(1, -1) : list);
      const index = isZip ? argumentAt({ text, call, at }).index : 1;
      if (all.length > 1) list = (all[index] ?? '').trim();
    }
    return list.match(/\w+/g) ?? [];
  });
}

export function pythonFollow(names: ReturnType<typeof pythonParts>) {
  const statementsOf = oncePer((part: Part): Statement[] =>
    part.lines
      .filter((l) => !IMPORT.test(l.text) && !/^\s*class\b/.test(l.text))
      .flatMap((l) => {
        const { parameters } = withoutTypes(l.text);
        const code = names.codeOf(part, l);
        const { text } = withoutTypes(
          code.replace(OWN_CLASS, (own) => 'cls'.padStart(own.length))
        );
        const { word, parts } = splitLine({ at: l.at, text });
        return parts.map((line, i) => ({
          line,
          found: namesIn(line.text),
          word: i === 0 ? word : '',
          parameters: DEF.test(l.text) ? parameters : null,
        }));
      })
  );
  /** The parameters of a function without the object that it belongs to. */
  const parametersOf = oncePer((part: Part): string[] => {
    const head = part.lines.find((l) => DEF.test(l.text));
    const all = head
      ? withoutTypes(head.text).parameters
      : part.lines.flatMap((l) => FIELD.exec(l.text)?.[1] ?? []);
    return all.filter((p) => !SELF.test(p));
  });
  /** The parameter that an argument is for. */
  const parameterAt = ({
    part,
    ...place
  }: Parameters<typeof argumentAt>[0] & { part: Part }): string | undefined => {
    const { text, at } = place;
    const { from, index } = argumentAt(place);
    const key = /^\s*(\w+)\s*=(?!=)/.exec(text.slice(from, at + 1))?.[1];
    const all = parametersOf(part);
    return key ?? all[Math.min(index, all.length - 1)];
  };
  const sizeOf = oncePer((part: Part) =>
    part.lines.reduce((n, l) => n + l.text.length, 1)
  );

  /** Follows it until a line or a call ends the search. */
  const follow = ({
    own,
    fixtures,
    isSource,
    members: given = [],
    ofObjects = false,
    effort,
    endsAt = () => false,
    endsIn,
  }: Followed) => {
    /** What gives it or holds it: functions and values, names in a function, and
     * members of any object. */
    const holds = new Set<Part>();
    const locals = new Map<Block, Set<string>>();
    const members = new Set(given);
    const queue = new Set(own);
    let isSeen = false;
    const mark = (part: Part, name: string | undefined) => {
      if (!name || SELF.test(name)) return;
      const found = names.resolve(part, name)?.parts ?? [];
      for (const p of found) if (p.kind === 'value') holds.add(p);
      if (found.length > 0 || names.boundIn(part.file).has(name)) return;
      locals.set(part.block, (locals.get(part.block) ?? new Set()).add(name));
    };
    const has = (part: Part, { use }: Found): boolean => {
      const { parts, chain } = names.partsFor(part, use);
      if (chain.some((n) => members.has(n))) return true;
      if (parts.length > 0)
        return parts.some((p) => isSource(p) || holds.has(p));
      for (let b: Block | null = part.block; b; b = b.parent)
        if (locals.get(b)?.has(use.root)) return true;
      return false;
    };
    /** The functions, or else the classes and values, that a call names. */
    const calledBy = (part: Part, { use }: Found, { name }: Call): Part[] => {
      const [root, ...chain] = name.split('.');
      const { parts, chain: rest } = names.partsFor(part, {
        ...use,
        root,
        chain,
      });
      if (rest.length === 0 || parts.some((p) => p.kind === 'def'))
        return parts;
      const methods = [...queue].filter(
        (p) => p.name === rest.at(-1) && p.block.parent?.kind === 'class'
      );
      return methods.length > 0 ? methods : parts;
    };
    /** Goes on in what a call runs. */
    const giveTo = (
      { line, own }: Place,
      { at }: Call,
      called: readonly Part[]
    ) => {
      const place = { text: line.text, call: at, at: own.use.at };
      const add = (part: Part) => {
        mark(part, parameterAt({ part, ...place }));
        queue.add(part);
      };
      for (const part of called) {
        if (part.kind === 'def') add(part);
        if (part.kind !== 'class') continue;
        const makes = names.memberOf(part, '__init__');
        for (const p of makes) add(p);
        const field = parameterAt({ part, ...place });
        if (makes.length === 0 && field) members.add(field);
      }
    };
    /** A function of the test that the one that gives it may call with it:
     * `ask("q", on_done=keep)`, `ask("q", seen.append)`. */
    const callBack = (
      part: Part,
      all: readonly Found[],
      { use, end }: Found
    ) => {
      for (const { use: given } of all) {
        if (given.at <= use.at || given.at >= end) continue;
        const { parts, chain } = names.partsFor(part, given);
        if (ADDS.test(chain.at(-1) ?? '')) mark(part, given.root);
        if (given.isCalled) continue;
        for (const p of parts.filter((p) => p.kind === 'def' && !isSource(p))) {
          for (const name of parametersOf(p)) mark(p, name);
          queue.add(p);
        }
      }
    };
    /** `@pytest.mark.parametrize("client", [Replay()])` */
    const giveCases = ({ part, line, calls }: Place) => {
      if (!calls.some((c) => /\bparametrize$/.test(c.name))) return;
      for (const name of names.textsIn(part, line)[0]?.text.match(/\w+/g) ?? [])
        mark(part, name);
    };
    /** Marks what holds it behind a line. */
    const keep = (place: Place) => {
      const { part, line, after, calls, target } = place;
      // `rows.append(answer)`, `self.rows["a"].append(answer)`
      for (const { name, owner } of calls) {
        if (!name.includes('.')) continue;
        const [root, member] = name.split('.');
        mark(part, owner ?? root);
        if (SELF.test(root)) members.add(member);
      }
      for (const name of namesOver(place)) mark(part, name);
      const over = GOES_OVER.exec(after);
      mark(part, over?.[1] ?? over?.[2]);
      for (const [, name, member] of target.matchAll(
        /(?<![.\w])(\w+)(?:\.(\w+))?/g
      )) {
        if (member) members.add(member);
        else if (part.kind === 'class') members.add(name);
        mark(part, name);
        const isOwn = part.kind === 'class' || (member && SELF.test(name));
        const object = ofObjects && isOwn ? names.classAround(part) : null;
        if (object) holds.add(object);
      }
      if (!RETURNS.test(line.text) || part.kind !== 'def') return;
      holds.add(part);
      if (part.block.parent?.kind === 'class') members.add(part.name);
    };
    const readPart = (part: Part): boolean => {
      effort.left -= sizeOf(part);
      for (const statement of statementsOf(part)) {
        const { line, found, parameters } = statement;
        for (const name of parameters ?? [])
          if (fixtures.get(name)?.some((f) => holds.has(f))) mark(part, name);
        if (parameters) continue;
        const target = TARGETS.exec(line.text)?.[0] ?? '';
        const all = found.filter((f) => has(part, f)).slice(0, MAX_NAMES);
        for (const own of all) {
          isSeen = true;
          if (own.use.isCalled) callBack(part, found, own);
          const its = around(line.text, own);
          if (!its) continue;
          const place = { ...statement, part, own, ...its, target };
          if (endsAt(place)) return true;
          if (own.use.at < target.length) continue;
          for (const call of its.calls) {
            const called = calledBy(part, own, call);
            const does = endsIn(place, call, called);
            if (does) return true;
            if (does === null) giveTo(place, call, called);
          }
          giveCases(place);
          keep(place);
        }
      }
      return false;
    };
    const known = () =>
      [holds, members, queue, ...locals.values()].reduce(
        (n, all) => n + all.size,
        0
      );
    let isFound = false;
    // Each round may find more that holds it.
    for (let size = -1; !isFound && size !== known() && effort.left > 0;) {
      size = known();
      for (const part of queue) if ((isFound = readPart(part))) break;
    }
    return { isFound, isSeen, has, own: [...queue], holds, members };
  };
  return { statementsOf, sizeOf, parametersOf, parameterAt, follow };
}
