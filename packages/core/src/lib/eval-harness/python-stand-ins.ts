/**
 * Whether a Python test or eval hands something of its own to the product that
 * takes the place of what it is to prove: a client with the same methods for an
 * eval, another asker for a test. It looks at what is handed over, not at its
 * name. Pure.
 */
import type { pythonFollow, Statement } from './python-follow';
import { nodeOf, type pythonCalled } from './python-called';
import { oncePer, type Part, type pythonParts } from './python-parts';
import { type Found, namesIn, nextSign } from './python-uses';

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
  follows: { statementsOf, parametersOf, parameterAt },
  called: { calledAs },
}: {
  parts: ReturnType<typeof pythonParts>;
  follows: ReturnType<typeof pythonFollow>;
  called: ReturnType<typeof pythonCalled>;
}) {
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

  /** The parameters of a function of the product that it uses instead of
   * something that surely leads to the calls. */
  const insteadIn = oncePer((leads: ReadonlySet<string>) => {
    const known = new Map<Part, Map<string, boolean>>();
    const isInstead = (part: Part, name: string, depth = 0): boolean => {
      const all = known.get(part) ?? new Map<string, boolean>();
      known.set(part, all);
      const before = all.get(name);
      if (before !== undefined || depth > MAX_DEPTH) return before ?? false;
      // Functions that call each other come back here.
      all.set(name, false);
      const isLeading = ({ use }: Found) =>
        names.partsFor(part, use).parts.some((p) => leads.has(nodeOf(p)));
      /** `reply(question, ask=ask)` */
      const isHandedOn = (text: string, { use }: Found) =>
        use.root === name &&
        use.chain.length === 0 &&
        use.within !== null &&
        calledAs(part, use.within.name).some((p) => {
          const at = { call: use.within!.at, at: use.at };
          const to = parameterAt({ part: p, text, ...at });
          return !!to && isInstead(p, to, depth + 1);
        });
      const does =
        insteadOf(part, name).some((code) => namesIn(code).some(isLeading)) ||
        statementsOf(part).some(({ line, found }) =>
          found.some((f) => isHandedOn(line.text, f))
        );
      all.set(name, does);
      return does;
    };
    return oncePer((part: Part) =>
      parametersOf(part)
        .slice(0, MAX_NAMES)
        .filter((name) => isInstead(part, name))
    );
  });
  return insteadIn;
}
