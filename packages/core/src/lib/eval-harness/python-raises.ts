/**
 * Whether a Python test waits for an error that the product raises before the AI
 * call and nowhere else: `with raises(ValueError): ask(text)` where `ask` starts
 * with `if len(text) > 100: raise ValueError`. Pure.
 */
import type { Line } from './python-blocks';
import type { pythonCalled } from './python-called';
import { CONDITION, DEF, type pythonFilled } from './python-filled';
import { SELF } from './python-follow';
import type { pythonGiven } from './python-given';
import type { pythonGuards } from './python-guards';
import { insideOf, piecesOf, readNothing } from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import { namesIn, type Statement, type Use } from './python-uses';

/** `with pytest.raises(ValueError):`, `self.assertRaises(ValueError, ask, "")` */
const WAITS = /(?<!\w)(?:raises|assertRaises(?:Regex)?)\s*(?=\()/;
const MAX_TEXT = 5000;
const RAISES = /^\s*raise\s+([\w.]+)/;
/** A test with one of these may give the product a bad answer. */
const STANDS_IN = /\b(?:patch|setattr|\w*Mock|return_value|side_effect)\b/;
const { truthOf } = readNothing(() => ['empty']);
/** A longer way, or more methods with one name, no person wrote. */
const MAX_DEPTH = 5;
const MAX_CALLED = 20;

/** The errors of a function before an AI call, and all others. */
interface Raised {
  before: Set<string>;
  after: Set<string>;
}
/** The errors that a call waits for: `raises((KeyError, ValueError))`. */
const waitedIn = (text: string): string[] => {
  const call = WAITS.exec(text);
  const open = call ? call.index + call[0].length : 0;
  const [first = ''] = call ? piecesOf(insideOf(text, open)) : [];
  return first.match(/\w+(?!\w|\s*\.)/g) ?? [];
};

export function pythonRaises({
  parts: names,
  called: { calledAs },
  filled: { filled, bodyOf },
  given: { isGiven },
  guards: { isWay },
}: {
  parts: ReturnType<typeof pythonParts>;
  called: ReturnType<typeof pythonCalled>;
  filled: ReturnType<typeof pythonFilled>;
  given: ReturnType<typeof pythonGiven>;
  guards: ReturnType<typeof pythonGuards>;
}) {
  const nameOf = ({ root, chain }: Use) => [root, ...chain].join('.');
  const known = new Map<Part, Raised>();
  const raisedIn = (part: Part, depth = 0): Raised => {
    const done = known.get(part);
    if (done) return done;
    const found: Raised = { before: new Set(), after: new Set() };
    // Functions that call each other come back here.
    known.set(part, found);
    let isAfter = false;
    const read = (body: readonly Statement[], isForNothing: boolean) => {
      for (const { line, body: inside } of body) {
        const to = isAfter ? found.after : found.before;
        const error = isForNothing ? null : RAISES.exec(line.text)?.[1];
        const uses = namesIn(line.text).map((f) => f.use);
        if (error) {
          to.add(error.split('.').at(-1)!);
          for (const { parts } of uses.map((u) => names.partsFor(part, u)))
            for (const p of parts)
              if (p.kind === 'class')
                for (const { name } of names.familyOf(p)) to.add(name);
        }
        for (const use of depth < MAX_DEPTH ? uses : []) {
          const all = use.isCalled ? calledAs(part, nameOf(use)) : [];
          for (const p of all.slice(0, MAX_CALLED)) {
            const { before, after } = raisedIn(p, depth + 1);
            for (const name of before) to.add(name);
            for (const name of after) found.after.add(name);
          }
        }
        isAfter ||= isWay(part, line);
        // `if not text: raise ValueError` is read with what the test gives.
        const code = CONDITION.exec(line.text)?.[1];
        read(inside, !!code && truthOf(code) === true);
      }
    };
    if (part.kind === 'def') read(bodyOf(part), false);
    // A class of data looks at its values when it is made.
    if (part.kind === 'class')
      for (const p of names.memberOf(part, '__post_init__').slice(0, 1))
        read(bodyOf(p), false);
    return found;
  };
  /** The places in a test where it waits for errors. */
  const waitingIn = oncePer((part: Part) => {
    const found: { from: number; to: number; errors: string[] }[] = [];
    const read = (body: readonly Statement[], errors: string[]) => {
      for (const { line, body: inside } of body) {
        const from = line.at;
        if (errors.length > 0)
          found.push({ from, to: from + line.text.length, errors });
        const own = inside.length > 0 ? waitedIn(line.text) : [];
        read(inside, own.length > 0 ? own : errors);
      }
    };
    read(bodyOf(part), []);
    return found;
  });
  /** Whether a test gives the product nothing that could fail after the call: no
   * stand-in, no fixture, nothing that the tests make. */
  const isPlain = oncePer((part: Part): boolean =>
    part.lines.every((line) => {
      if (STANDS_IN.test(line.text)) return false;
      const uses = namesIn(filled(part, line)).map((f) => f.use);
      const isOwn = uses.some((use) => {
        // `self.asker.ask(…)` asks what `setUp` made.
        if (SELF.test(use.root))
          return use.chain.slice(0, 1).some((n) => !/^(?:assert|subT)/.test(n));
        const { parts } = names.partsFor(part, use);
        return parts.some((p) =>
          p.kind === 'value'
            ? p.lines.some((l) => /\w\(/.test(l.text))
            : calledAs(part, nameOf(use)).length === 0
        );
      });
      return !isOwn && (!DEF.test(line.text) || isGiven(part, line));
    })
  );
  return {
    /** Whether a call in a test ends with such an error. With `isInside`, one
     * of its arguments does. */
    isRaised: (part: Part, line: Line, use: Use, isInside = false): boolean => {
      if (line.text.length > MAX_TEXT) return false;
      const at = line.at + use.at;
      const errors = use.isCalled
        ? (waitingIn(part).find((w) => w.from <= at && at < w.to)?.errors ?? [])
        : waitedIn(use.within ? line.text.slice(0, use.at) : '');
      if (errors.length === 0 || !isPlain(part)) return false;
      const all = calledAs(part, nameOf(use)).map((p) => raisedIn(p));
      return (
        all.length > 0 &&
        all.every(
          ({ before, after }) =>
            (isInside || errors.some((e) => before.has(e))) &&
            !errors.some((e) => after.has(e))
        )
      );
    },
  };
}
