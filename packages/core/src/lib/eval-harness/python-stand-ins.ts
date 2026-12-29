/**
 * Whether a Python test or eval hands something of its own to the product that
 * takes the place of what it is to prove: a client with the same methods for an
 * eval, another asker for a test. It looks at what is handed over, not at its
 * name. Pure.
 */
import {
  type Followed,
  type pythonFollow,
  type Statement,
} from './python-follow';
import type { Line } from './python-blocks';
import { nodeOf, type pythonCalled } from './python-called';
import { doneBy } from './python-judging';
import { oncePer, type Part, type pythonParts } from './python-parts';
import { type Found, namesIn, nextSign } from './python-uses';

const DEF = /^\s*(?:async\s+)?def\b/;
/** An argument that is none, or `*args`. */
const NOTHING = /^\s*(?:None\s*|\*[\s\S]*)?$/;
const RETURNS = /^\s*(?:return|yield)\b/;
/** What a session for an address is asked for. */
const SENDS = 'post|request|send';
/** A longer way from a parameter to what it stands for no person wrote. */
const MAX_DEPTH = 5;
/** More parameters no person wrote. */
const MAX_NAMES = 50;

const indentOf = ({ line }: Statement) => line.text.search(/\S/);
/** The ways to use something else when `ask` is not given. */
const absentAs = (name: string) => ({
  /** `ask or …`, `ask if ask is not None else …` */
  first: new RegExp(`(?<![.\\w])${name}\\s{1,9}(?:or|if)\\b`),
  /** `… if ask is None else ask` */
  last: new RegExp(
    `\\bif\\s{1,9}(?:not\\s{1,9}${name}|${name}\\s{1,9}is\\s{1,9}None)\\s{1,9}else\\b`
  ),
  /** `if ask is None:` and, with an `else`, `if ask:` */
  none: new RegExp(`^\\s*if\\s+(?:not\\s+${name}|${name}\\s+is\\s+None)\\s*:`),
  some: new RegExp(`^\\s*if\\s+${name}(?:\\s+is\\s+not\\s+None)?\\s*:`),
  /** `ask=…` at the start of a function, or in a class */
  given: new RegExp(`(?<![.\\w])${name}\\s*=(?!=)`),
});

export function pythonStandIns({
  parts: names,
  follows: { follow, statementsOf, sizeOf, parametersOf, parameterAt },
  called: { methodsAs, calledAs, firstOf },
  isTestSide,
}: {
  parts: ReturnType<typeof pythonParts>;
  follows: ReturnType<typeof pythonFollow>;
  called: ReturnType<typeof pythonCalled>;
  isTestSide: (file: string) => boolean;
}) {
  const isOfProduct = (p: Part) => !isTestSide(p.file);
  /** The code that a function runs when it does not get a parameter. */
  const insteadOf = (part: Part, name: string): string[] => {
    const all = statementsOf(part);
    const { first, last, none, some, given } = absentAs(name);
    const out: string[] = [];
    for (const [i, { line, parameters }] of all.entries()) {
      const { text } = line;
      if (!text.includes(name)) continue;
      if (parameters || part.kind === 'class') {
        const at = given.exec(text);
        const from = at ? at.index + at[0].length : text.length;
        out.push(text.slice(from, nextSign(text, from, ',)')));
        continue;
      }
      out.push(text.slice(first.exec(text)?.index ?? text.length));
      out.push(text.slice(0, last.exec(text)?.index ?? 0));
      const isElse = some.test(text);
      if (!isElse && !none.test(text)) continue;
      let isIn = !isElse;
      for (let n = i + 1; n < all.length; n++) {
        const next = all[n];
        const isInside =
          next.line.at === line.at + text.length ||
          indentOf(next) > indentOf(all[i]);
        if (isInside && isIn) out.push(next.line.text);
        if (isInside) continue;
        if (isIn || next.word !== 'else') break;
        isIn = true;
      }
    }
    return out;
  };

  const known = new Map<Part, Map<string, Set<string>>>();
  /** What a function of the product uses when it does not get a parameter, by
   * the names in the graph. */
  const insteadFor = (part: Part, name: string, depth = 0): Set<string> => {
    const all = known.get(part) ?? new Map<string, Set<string>>();
    known.set(part, all);
    const before = all.get(name);
    if (before) return before;
    const nodes = new Set<string>();
    if (depth > MAX_DEPTH) return nodes;
    // Functions that call each other come back here.
    all.set(name, nodes);
    const add = (node: string) => {
      if (nodes.size < MAX_NAMES) nodes.add(node);
    };
    for (const code of insteadOf(part, name))
      for (const { use } of namesIn(code))
        for (const p of names.partsFor(part, use).parts) add(nodeOf(p));
    /** `reply(question, ask=ask)` */
    for (const { line, found } of statementsOf(part))
      for (const { use } of found) {
        const { root, chain, within, at } = use;
        if (root !== name || chain.length > 0 || !within) continue;
        const place = { text: line.text, call: within.at, at };
        for (const p of calledAs(part, within.name)) {
          const to = parameterAt({ part: p, ...place });
          if (to) insteadFor(p, to, depth + 1).forEach(add);
        }
      }
    return nodes;
  };
  /** The parameters of a function that take the place of something. */
  const insteadIn = oncePer(
    (part: Part) =>
      new Map(
        parametersOf(part)
          .slice(0, MAX_NAMES)
          .map((name) => [name, insteadFor(part, name)] as const)
          .filter(([, nodes]) => nodes.size > 0)
      )
  );
  /** The calls in a function of a test that may give such a parameter. */
  const givingIn = oncePer((part: Part) =>
    statementsOf(part).flatMap(({ line: { text }, found }) =>
      found.flatMap(({ use, end }) => {
        if (!use.isCalled) return [];
        let call = text.indexOf('(', use.at);
        let called = calledAs(part, [use.root, ...use.chain].join('.'));
        if (called.length === 0) {
          called = firstOf(part, found, call);
          if (called.length > 0) call = nextSign(text, call + 1, ',)');
        }
        const taking = called.filter((p) => insteadIn(p).size > 0);
        return taking.length > 0 ? [{ text, found, call, end, taking }] : [];
      })
    )
  );

  type Asked = Pick<Followed, 'fixtures' | 'effort'> & { own: readonly Part[] };
  /** What a class of the test has, also from the classes that it extends. */
  const ofTest = (p: Part) =>
    [...names.familyOf(p)]
      .filter((c) => !isOfProduct(c))
      .flatMap(names.allInside);
  /** Whether an object of such a class of the test goes to the product. */
  const isHanded = (asked: Asked, isOne: (p: Part) => boolean): boolean => {
    const isSource = oncePer(
      (p: Part) => p.kind === 'class' && !isOfProduct(p) && isOne(p)
    );
    if (!asked.own.some(isSource)) return false;
    return follow({
      ...asked,
      isSource,
      ofObjects: true,
      endsIn: ({ part, found }, { name, at }, called) =>
        called.some(isOfProduct) ||
        (called.length === 0 &&
          (firstOf(part, found, at).some(isOfProduct) ||
            (name.includes('.') &&
              doneBy(name) !== 'holds' &&
              methodsAs(name.split('.').at(-1)!).length > 0))) ||
        null,
    }).isFound;
  };
  /** Whether the product gets an object of the test that it may ask in the place
   * of one of its own. */
  const givesObjects = (asked: Asked) =>
    isHanded(asked, (p) =>
      ofTest(p).some((m) => m.kind === 'def' && methodsAs(m.name).length > 0)
    );

  const handsOver = ({
    own,
    fixtures,
    effort,
    leads,
    surely,
    callee,
    isEval,
  }: Asked & {
    /** The names that may lead to the call that it is to prove, and those that
     * surely do. */
    leads: ReadonlySet<string>;
    surely: ReadonlySet<string>;
    /** `chat.completions.create` */
    callee: string;
    isEval: boolean;
  }): boolean => {
    if (effort.left <= 0) return true;
    const [last, ...before] = callee.split('.').reverse();
    const asked = callee === 'endpoint' ? SENDS : `${last}(?:_\\w+)?`;
    const isAsked = new RegExp(`^(?:${asked}|__getattr__)$`);
    const doesLead = (p: Part) => leads.has(nodeOf(p));
    /** Whether the test also has the names on the way to the method: `responses`
     * of `client.responses.create`. */
    const hasNames = oncePer((_: null) => {
      const all = new Set(own);
      for (const p of all) for (const m of names.allInside(p)) all.add(m);
      return before.every((name) => {
        const word = new RegExp(`\\b${name}\\b`);
        return [...all].some((p) => {
          effort.left -= sizeOf(p);
          return p.lines.some(
            (l) =>
              word.test(l.text) ||
              names.textsIn(p, l).some((t) => word.test(t.text))
          );
        });
      });
    });
    /** A class of the test that answers in the place of the client, and does not
     * pass on to the real one. */
    const answers = oncePer((p: Part): boolean =>
      ofTest(p).some((m) => {
        if (m.kind === 'class') return answers(m);
        if (m.kind !== 'def' || !isAsked.test(m.name)) return false;
        const passesOn = new RegExp(
          `\\.\\s*${m.name}\\s*\\(|\\bgetattr\\s*\\(`
        );
        return (
          !doesLead(m) &&
          !m.lines.some((l) => passesOn.test(l.text)) &&
          (m.name === '__getattr__' || hasNames(null))
        );
      })
    );
    if (isEval && isHanded({ own, fixtures, effort }, answers)) return true;
    // `SimpleNamespace(create=lambda **options: answer)`
    const sets = new RegExp(
      `(?<![.\\w])(?:${asked})\\s{0,9}=\\s{0,9}(?!=|(?:True|False|None)\\b)[A-Za-z_]`
    );
    /** `type("Client", (), {"create": canned})` */
    const isKeyIn = (p: Part, l: Line) =>
      names
        .textsIn(p, l)
        .some(
          (t) =>
            isAsked.test(t.text) &&
            /^["']\s{0,9}:/.test(l.text.slice(t.end - l.at, t.end - l.at + 12))
        );
    if (isEval)
      for (const p of own)
        if (
          p.lines.some(
            (l) => (!DEF.test(l.text) && sets.test(l.text)) || isKeyIn(p, l)
          )
        )
          return true;

    /** A fixture that gives nothing. */
    const isNone = (name: string) => {
      const [part] = fixtures.get(name) ?? [];
      const gives = part?.lines.filter((l) => RETURNS.test(l.text)) ?? [];
      return !!part && gives.every((l) => /\bNone\s*$/.test(l.text));
    };
    /** The arguments that take the place of something that leads there. */
    const others: {
      part: Part;
      found: readonly Found[];
      from: number;
      to: number;
    }[] = [];
    for (const part of own)
      for (const { text, found, call, end, taking } of givingIn(part))
        for (let from = call + 1; from < end;) {
          const to = nextSign(text, from, ',)');
          effort.left -= to - call;
          if (effort.left <= 0) return true;
          const code = text.slice(from, to).replace(/^\s*\w+\s*=(?!=)/, '');
          const isInstead = taking.some((part) => {
            const name = parameterAt({ part, text, call, at: to }) ?? '';
            const nodes = insteadIn(part).get(name) ?? [];
            return [...nodes].some((node) => surely.has(node));
          });
          if (isInstead && !NOTHING.test(code) && !isNone(code.trim()))
            others.push({ part, found, from, to });
          from = to + 1;
        }
    if (others.length === 0) return effort.left <= 0;
    const { has } = follow({
      own,
      fixtures,
      effort,
      isSource: doesLead,
      endsIn: (_, __, called) => (called.some(isOfProduct) ? false : null),
    });
    // Each of them has to be the real thing.
    return others.some(
      ({ part, found, from, to }) =>
        !found.some((f) => f.use.at >= from && f.use.at < to && has(part, f))
    );
  };
  return { givesObjects, handsOver };
}
