/**
 * Follows something by name through the lines of a Python test or eval and its
 * helpers, whatever their conditions: the answer of the model, or a stand-in for
 * it. It goes on through names, lists, members, results of functions, fixtures
 * and parameters. Pure.
 */
import type { Block, Line } from './python-blocks';
import { IMPORT } from './python-names';
import { insideOf, outside, piecesOf } from './python-nothing';
import { addTo, oncePer, type Part, type pythonParts } from './python-parts';
import { type Kind, loopAt, type Reading } from './python-weak';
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
/** `with open(…) as a:` */
const AS = /\bas\s+(\w+)/;
/** What stands behind a name of a loop, up to its list. */
const OVER = /^[\w\s,()]*?\bin\s+/;
/** What gives each part of a list on: `sorted(cases, …)`, `(c for c in cases)`. */
const GOES_OVER =
  /^\s*(?:(?:\w+\.){0,3}(zip|enumerate|sorted|reversed|list|tuple|iter|tqdm|track|islice|sample)\s*\(|[([]\s*(\w+)\s+for\s+\2\s+in\b)/;
/** `cases`, `self.cases`, `cases[:10]`, `data["cases"]`, `cases.values()` */
const LIST = /^\s*(\w+)(?:\.(\w+))?\b(?!\s*\()/;
export const ADDS = /^(?:append|add|put|put_nowait|extend|update|setdefault)$/;
/** `answers[q] =` */
const PUTS_IN = /^\s*(?:\w+\s*\.\s*)*(\w+)\s*\[/;
/** `row["got"] =` and `row["runs"].append` */
export const UNDER_KEY =
  /\[\s*[a-zA-Z]{0,2}(["'])[^"']*\1\s*\]\s*(?:[-+*/|]?=\s*|\.\s*\w+)$/;
/** `want: str = ""` in a class */
const FIELD = /^\s*(\w+)\s*(?::|=(?!=))/;
/** The names that a line gives to something. */
const SETS = /^\s*(\w+)\b[^=(]*=(?!=)|\bas\s+(\w+)/g;
/** `there = There("x")` */
const MADE = /=\s*(\w+)\s*\(/;
/** The class of a test, without its name. */
const OWN_CLASS = /\btype\(self\)|\bself\.__class__\b/g;

/** More names in one line no person wrote. */
const MAX_NAMES = 50;

export interface Statement {
  line: Line;
  /** `if` of `if a:` */
  word: string;
  found: readonly Found[];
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
  /** With the functions here that each of them names. */
  calls: (Call & { owner?: string; called: readonly Part[] })[];
  /** What gets it: `a.b` of `a.b = …`. */
  target: string;
  /** What it is, and the members of it that are asked for. */
  kind: Kind;
  rest: readonly string[];
  /** All that its name may be. */
  kinds: ReadonlyMap<Kind, unknown>;
}
/** What else gets the answer from a call: a parameter of a function. */
export interface Given {
  part: Part;
  name: string;
}

/** Where a line gives it on, and as what. */
type Made = Pick<Reading, 'into' | 'over' | 'gives' | 'names'> &
  Partial<Pick<Reading, 'each'>>;

export interface Followed {
  /** What runs of the test or the eval. */
  own: Iterable<Part>;
  fixtures: ReadonlyMap<string, readonly Part[]>;
  /** Whether a function, class or value gives what is followed. */
  isSource: (part: Part) => boolean;
  /** What such a one gives; without this all is followed as the same. */
  kindOf?: (part: Part) => Kind;
  /** The members that give it. */
  members?: Iterable<readonly [string, Kind]>;
  /** Whether an object of the test that has it counts as it: `self.a = …`. */
  ofObjects?: boolean;
  /** How many characters it may still read. */
  effort: { left: number };
  /** How much is known besides what the names hold. */
  size?: () => number;
  /** Whether the search ends at a place, or what the line makes of it. */
  endsAt?: (place: Place) => boolean | Made;
  /** Null for a call that it is followed into. */
  endsIn: (
    place: Place,
    call: Call,
    called: readonly Part[]
  ) => boolean | readonly Given[] | null;
}
/** What holds one kind of it: functions and values, names in a function, and
 * members of any object. */
interface Held {
  parts: Set<Part>;
  locals: Map<Block, Set<string>>;
  members: Set<string>;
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
function namesOver({ line: { text }, own, calls }: Place): string[] {
  const at = own.use.at;
  return [...text.slice(0, at).matchAll(LOOP)].flatMap((found) => {
    const [loop, targets] = found;
    const from = found.index + loop.length;
    if (nextSign(text, from, ')]}') < at) return [];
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

/** What a call makes of the thing that it adds to: `answers.append(answer)`. */
export const listed = (name: string, kind: Kind): Kind =>
  kind === 'whole' && /\.append$/.test(name) ? 'list' : kind;

/** What a thing is that has it under a key that is no name: `by[q] = answer`. */
const heldBy = (kind: Kind): Kind =>
  kind === 'whole' ? 'list' : kind === 'row' ? 'table' : kind;

/** The list of a loop for one of its names: `cases` for `case` in
 * `for i, (case, want) in enumerate(zip(cases, wants)):`. */
export function listOver({ line: { text }, own }: Place): string {
  const isName = loopAt(text, own.use.at) === 'name';
  const over = isName && OVER.exec(text.slice(own.end));
  if (!over) return '';
  const names = text.slice(0, own.use.at).split(/[()]/).at(-1)!;
  const index = names.split(',').length - 1;
  let list = text.slice(own.end + over[0].length);
  for (let by; (by = GOES_OVER.exec(list));) {
    const open = by[0].length;
    list =
      by[1] === 'zip'
        ? (piecesOf(insideOf(list, open - 1))[index] ?? '')
        : list.slice(open);
  }
  return list;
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
  /** The lines that give something a name. */
  const setsIn = oncePer((part: Part) => {
    const by = new Map<string, Line[]>();
    for (const line of part.lines)
      for (const [, name, file] of line.text.matchAll(SETS))
        addTo(by, name ?? file, line);
    return by;
  });
  /** The one line that gives a name its value, and where that is. */
  const setAt = (from: Part, name: string) => {
    const [part = from] = names.resolve(from, name)?.parts ?? [];
    const lines = setsIn(part).get(name) ?? [];
    return lines.length === 1 ? { part, line: lines[0] } : null;
  };
  /** What a call of an object of a class runs. */
  const callOf = (part: Part, name: string): Part[] =>
    (names.resolve(part, name)?.parts ?? [])
      .filter((p) => p.kind === 'class')
      .flatMap((p) => names.memberOf(p, '__call__'));
  /** The same for a name that holds one: `there = There()`. */
  const callBehind = (from: Part, name: string): Part[] => {
    const set = setAt(from, name);
    const made = set && MADE.exec(set.line.text)?.[1];
    return made ? callOf(set.part, made) : [];
  };
  const sizeOf = oncePer((part: Part) =>
    part.lines.reduce((n, l) => n + l.text.length, 1)
  );

  /** Follows it until a line or a call ends the search. */
  const follow = ({
    own,
    fixtures,
    isSource,
    kindOf = () => 'whole',
    members: given = [],
    ofObjects = false,
    effort,
    size: more = () => 0,
    endsAt = () => false,
    endsIn,
  }: Followed) => {
    const held = new Map<Kind, Held>();
    const heldAs = (kind: Kind): Held => {
      const all = held.get(kind) ?? {
        parts: new Set(),
        locals: new Map(),
        members: new Set(),
      };
      held.set(kind, all);
      return all;
    };
    for (const [name, kind] of given) heldAs(kind).members.add(name);
    const queue = new Set(own);
    let isSeen = false;
    const mark = (part: Part, name: string | undefined, kind: Kind | null) => {
      if (!name || !kind || SELF.test(name)) return;
      const { parts, locals } = heldAs(kind);
      const found = names.resolve(part, name)?.parts ?? [];
      for (const p of found) if (p.kind === 'value') parts.add(p);
      if (found.length > 0 || names.boundIn(part.file).has(name)) return;
      locals.set(part.block, (locals.get(part.block) ?? new Set()).add(name));
    };
    /** The parameters that a function puts it into: `def run(row): row["got"] = …` */
    const filled = new Map<Part, Map<string, Kind>>();
    /** Marks what gets it in a function, also for those that call this one. */
    const fill = (part: Part, name: string | undefined, kind: Kind) => {
      mark(part, name, kind);
      if (!name || part.kind !== 'def') return;
      if (!parametersOf(part).includes(name)) return;
      filled.set(part, (filled.get(part) ?? new Map()).set(name, kind));
    };
    /** Marks what a call gives to such a function: `run(row)`, `map(run, rows)`. */
    const fillAt = (part: Part, text: string, all: readonly Found[]) => {
      if (filled.size === 0) return;
      const inside = new Map<number, Found[]>();
      for (const f of all) if (f.use.within) addTo(inside, f.use.within.at, f);
      for (const { use, end } of all) {
        const call = use.isCalled ? text.indexOf('(', use.at) : use.within?.at;
        const to = names.partsFor(part, use).parts.find((p) => filled.has(p));
        if (call === undefined || !to) continue;
        const from = use.isCalled ? call : nextSign(text, end, ',');
        for (const { use: given } of (inside.get(call) ?? []).slice(
          0,
          MAX_NAMES
        )) {
          if (given.at <= from) continue;
          const at = { text, call: from, at: given.at };
          const name = parameterAt({ part: to, ...at });
          const kind = name && filled.get(to)!.get(name);
          if (kind) fill(part, given.root, kind);
        }
      }
    };
    /** What a name in a part stands for, with the members that are asked of
     * it. */
    const kindsAt = (part: Part, { use }: Found) => {
      const { parts: named, chain } = names.partsFor(part, use);
      const isCall = use.isCalled && chain.length === 0;
      const runs = isCall ? callBehind(part, use.root) : [];
      const parts = [...named, ...runs.filter((p) => !isSource(p))];
      const kinds = new Map<Kind, readonly string[]>();
      for (const [kind, { members }] of held)
        for (const [i, name] of chain.entries())
          if (members.has(name)) kinds.set(kind, chain.slice(i + 1));
      if (kinds.size > 0) return kinds;
      for (const p of parts) if (isSource(p)) kinds.set(kindOf(p), chain);
      for (const [kind, { parts: holding, locals }] of held) {
        if (parts.some((p) => holding.has(p))) kinds.set(kind, chain);
        if (parts.length > 0) continue;
        for (let b: Block | null = part.block; b; b = b.parent)
          if (locals.get(b)?.has(use.root)) kinds.set(kind, chain);
      }
      return kinds;
    };
    /** The functions, or else the classes and values, that a call names. */
    const calledBy = (
      part: Part,
      { use }: Found,
      { name, owner }: Call & { owner?: string }
    ): Part[] => {
      const [root, ...chain] = name.split('.');
      const runs = root
        ? callBehind(part, name)
        : callOf(part, (chain.length === 0 && owner) || '');
      if (runs.length > 0 && !runs.some(isSource)) return runs;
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
      { line, own, kind }: Place,
      { at }: Call,
      called: readonly Part[]
    ) => {
      const place = { text: line.text, call: at, at: own.use.at };
      const add = (part: Part) => {
        mark(part, parameterAt({ part, ...place }), kind);
        queue.add(part);
      };
      for (const part of called) {
        if (part.kind === 'def') add(part);
        if (part.kind !== 'class') continue;
        const makes = names.memberOf(part, '__init__');
        for (const p of makes) add(p);
        const field = parameterAt({ part, ...place });
        if (makes.length === 0 && field) heldAs(kind).members.add(field);
      }
    };
    /** A function of the test that the one that gives it may call with it:
     * `ask("q", on_done=keep)`, `ask("q", seen.append)`. */
    const callBack = (
      { part, own: { use, end }, kind }: Pick<Place, 'part' | 'own' | 'kind'>,
      all: readonly Found[]
    ) => {
      for (const { use: given } of all) {
        if (given.at <= use.at || given.at >= end) continue;
        const { parts, chain } = names.partsFor(part, given);
        if (ADDS.test(chain.at(-1) ?? '')) mark(part, given.root, kind);
        if (given.isCalled) continue;
        for (const p of parts.filter((p) => p.kind === 'def' && !isSource(p))) {
          for (const name of parametersOf(p)) mark(p, name, kind);
          queue.add(p);
        }
      }
    };
    /** `@pytest.mark.parametrize("client", [Replay()])` */
    const giveCases = ({ part, line, calls, kind }: Place) => {
      if (!calls.some((c) => /\bparametrize$/.test(c.name))) return;
      for (const name of names.textsIn(part, line)[0]?.text.match(/\w+/g) ?? [])
        mark(part, name, kind);
    };
    /** Marks what holds it behind a line. */
    const keep = (
      place: Place,
      { into, over, gives, names: own, each = [] }: Made
    ) => {
      const { part, line, after, calls, target } = place;
      for (const { name, kind, at } of each)
        for (const p of calledBy(part, place.own, { name, at: 0 })) {
          if (p.kind !== 'def' || isSource(p)) continue;
          for (const [i, to] of parametersOf(p).entries())
            if (at === undefined || at === i || at === to) mark(p, to, kind);
          queue.add(p);
        }
      // `rows.append(answer)`, `self.rows["a"].append(answer)`
      for (const [i, { name, at, ...call }] of calls.entries()) {
        if (!name.includes('.') || !into[i]) continue;
        // `by.setdefault(level, []).append(answer)`
        const isBefore = ({ use, end }: Found) =>
          use.chain.at(-1) === 'setdefault' &&
          /^\s*\.\s*\w+$/.test(line.text.slice(end, at));
        const owner = call.owner ?? place.found.find(isBefore)?.use.root;
        const isUnder = UNDER_KEY.test(line.text.slice(0, at));
        // `by[level].append(row)`
        const isKeyed = owner !== undefined && into[i] === 'row';
        const kind = isUnder
          ? 'row'
          : isKeyed
            ? 'table'
            : listed(name, into[i]);
        const [root, member] = name.split('.');
        fill(part, owner ?? root, kind);
        if (SELF.test(root)) heldAs(kind).members.add(member);
      }
      for (const name of namesOver(place)) mark(part, name, over);
      for (const [name, kind] of own) mark(part, name, kind);
      // `for case in cases:` with `case["got"] = answer` in it
      if (place.kind === 'row') {
        const [, list, member] = LIST.exec(listOver(place)) ?? [];
        if (list) fill(part, list, 'row');
        if (list && SELF.test(list)) heldAs('row').members.add(member);
      }
      if (!gives) return;
      const { members, parts } = heldAs(gives);
      mark(part, AS.exec(after)?.[1], gives);
      const holder = PUTS_IN.exec(target)?.[1];
      const isRow = UNDER_KEY.test(target);
      const holds = isRow ? 'row' : heldBy(gives);
      // `row[key] =` is no value for `key`.
      for (const [, name, member] of outside(target).matchAll(
        /(?<![.\w])(\w+)(?:\.(\w+))?/g
      )) {
        if (member)
          heldAs(member === holder ? holds : gives).members.add(member);
        else if (part.kind === 'class') members.add(name);
        if (name === holder) fill(part, name, holds);
        else if (member) fill(part, name, 'row');
        else mark(part, name, gives);
        const isOwn = part.kind === 'class' || (member && SELF.test(name));
        const object = ofObjects && isOwn ? names.classAround(part) : null;
        if (object) parts.add(object);
      }
      if (!RETURNS.test(line.text) || part.kind !== 'def') return;
      parts.add(part);
      if (part.block.parent?.kind === 'class') members.add(part.name);
    };
    /** Goes on from one place; whether the search ends there. */
    const readPlace = (place: Place): boolean => {
      const { own, kind, calls, target } = place;
      const read = endsAt(place);
      if (read === true) return true;
      if (own.use.at < target.length) return false;
      const made: Made = read || {
        into: calls.map(() => kind),
        over: kind,
        gives: kind,
        names: [],
      };
      for (const [i, call] of calls.entries()) {
        const as = made.into[i];
        const { called } = call;
        if (!as) continue;
        const does = endsIn({ ...place, kind: as }, call, called);
        if (does === true) return true;
        if (does === null) giveTo({ ...place, kind: as }, call, called);
        for (const { part: to, name } of does || []) {
          mark(to, name, as);
          queue.add(to);
        }
      }
      giveCases(place);
      keep(place, made);
      return false;
    };
    const readPart = (part: Part): boolean => {
      effort.left -= sizeOf(part);
      for (const statement of statementsOf(part)) {
        const { line, found, parameters } = statement;
        for (const name of parameters ?? [])
          for (const f of fixtures.get(name) ?? [])
            for (const [kind, { parts }] of [...held])
              if (parts.has(f)) mark(part, name, kind);
        if (parameters) continue;
        fillAt(part, line.text, found);
        const target = TARGETS.exec(line.text)?.[0] ?? '';
        const all = found
          .map((own) => ({ own, kinds: kindsAt(part, own) }))
          .filter(({ kinds }) => kinds.size > 0)
          .slice(0, MAX_NAMES);
        for (const { own, kinds } of all) {
          isSeen = true;
          const its = around(line.text, own);
          for (const [kind, rest] of kinds) {
            const at = { part, own, kind };
            if (own.use.isCalled) callBack(at, found);
            if (!its) continue;
            const calls = its.calls.map((call) => ({
              ...call,
              called: calledBy(part, own, call),
            }));
            const its_ = { ...at, ...its, calls, rest, kinds };
            const place = { ...statement, ...its_, target };
            if (readPlace(place)) return true;
          }
        }
      }
      return false;
    };
    const known = () => {
      let size = queue.size + more();
      for (const { parts, locals, members } of held.values())
        for (const all of [parts, members, ...locals.values()])
          size += all.size;
      for (const all of filled.values()) size += all.size;
      return size;
    };
    let isFound = false;
    // Each round may find more that holds it.
    for (let size = -1; !isFound && size !== known() && effort.left > 0;) {
      size = known();
      for (const part of queue) if ((isFound = readPart(part))) break;
    }
    const has = (part: Part, found: Found) => kindsAt(part, found).size > 0;
    return { isFound, isSeen, has, own: [...queue], held };
  };
  return {
    statementsOf,
    sizeOf,
    parametersOf,
    parameterAt,
    setsIn,
    setAt,
    callOf,
    callBehind,
    follow,
  };
}
