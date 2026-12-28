/**
 * Follows something by name through the lines of a Python test or eval and its
 * helpers, whatever their conditions: the answer of the model, or a stand-in for
 * it. It goes on through names, lists, members, results of functions, fixtures
 * and parameters. Pure.
 */
import type { Line } from './python-blocks';
import { IMPORT } from './python-names';
import { oncePer, type Part, type pythonParts } from './python-parts';
import {
  type Found,
  namesIn,
  nextSign,
  splitLine,
  withoutTypes,
} from './python-uses';

const DEF = /^\s*(?:async\s+)?def\b/;
export const SELF = /^(?:self|cls)$/;
/** `want: str = ""` in a class */
const FIELD = /^\s*(\w+)\s*(?::|=(?!=))/;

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

  return { statementsOf, sizeOf, parametersOf, parameterAt };
}
