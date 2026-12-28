/**
 * Follows something by name through the lines of a Python test or eval and its
 * helpers, whatever their conditions: the answer of the model, or a stand-in for
 * it. It goes on through names, lists, members, results of functions, fixtures
 * and parameters. Pure.
 */
import type { Block, Line } from './python-blocks';
import { IMPORT } from './python-names';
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
const TARGETS = /^[^=(!<>]*[^=(!<>]=(?!=)/;
/** `want: str = ""` in a class */
const FIELD = /^\s*(\w+)\s*(?::|=(?!=))/;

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

export function pythonFollow(names: ReturnType<typeof pythonParts>) {
  const statementsOf = oncePer((part: Part): Statement[] =>
    part.lines
      .filter((l) => !IMPORT.test(l.text) && !/^\s*class\b/.test(l.text))
      .flatMap((l) => {
        const { parameters } = withoutTypes(l.text);
        const { text } = withoutTypes(names.codeOf(part, l));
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
    text,
    call,
    at,
  }: {
    part: Part;
    text: string;
    /** Where the bracket of the call opens, and where the argument stands. */
    call: number;
    at: number;
  }): string | undefined => {
    let [from, index] = [call + 1, 0];
    for (let end; (end = nextSign(text, from, ',)')) < at; from = end + 1)
      index++;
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
          const its = around(line.text, own);
          if (own.use.at < target.length || !its) continue;
          const place = { ...statement, part, own, ...its, target };
          if (endsAt(place)) return true;
          for (const call of its.calls) {
            const called = calledBy(part, own, call);
            if (endsIn(place, call, called)) return true;
          }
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
    return { isFound, isSeen, has, own: [...queue] };
  };
  return { statementsOf, sizeOf, parametersOf, parameterAt, follow };
}
