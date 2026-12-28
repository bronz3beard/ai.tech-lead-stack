/**
 * Whether a function of the product leaves before the AI call because of what a
 * Python test gives it: `if not text: return ""` for an empty text. It is read
 * with the values that are surely nothing and with the size of written texts;
 * what cannot be told counts as one that lets it go on. Pure.
 */
import type { Line } from './python-blocks';
import { nodeOf, type pythonCalled } from './python-called';
import {
  CALLS,
  CONDITION,
  DEF,
  FILLS,
  LOOP,
  MAKES,
  NAME,
  type pythonFilled,
  SETS,
  type Values,
} from './python-filled';
import type { pythonGiven } from './python-given';
import { anyNamed } from './python-names';
import {
  cutAt,
  insideOf,
  isNothing,
  type Nothing,
  piecesOf,
  readNothing,
} from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';
import type { pythonRequests } from './python-requests';
import {
  type Found,
  namesIn,
  type Piece,
  type Statement,
  type Use,
} from './python-uses';

/** How a block ends: at the call, or where that cannot be told; because of the
 * values; in any case; with an error; only this round of a loop; or not. */
type End = 'call' | 'empty' | 'left' | 'error' | 'round' | null;
interface State {
  part: Part;
  values: Values;
  /** The members among them, and what functions give: `question.text`, `load()`. */
  members: readonly string[];
  /** The lists that the function makes itself. */
  made: Set<string>;
  /** Whether something that leads to the call did not run. */
  isCut: boolean;
  depth: number;
}

/** `a, b = …`, `a += …`; `with … as a:` */
const TARGETS = /^[^=(!<>[]*=(?!=)/;
const AS = /\bas\s+\(?(\w+)/g;
const ASKS_SIZE = /\blen\s*\(/;
const FAILS = /^\s*raise\b|(?<!\w)(?:abort|_?exit)\s*\(/;
/** `self.assertRaises(ValueError, ask, "")` */
const WAITS = /(?:^|\.)(?:raises|assertRaises\w*)$/;
/** `return text and ask(text)` */
const START = /^\s*(?:return|yield|await|\w+\s*=(?!=))\s*/;
/** A longer way, or a longer line, no person wrote. */
const MAX_DEPTH = 5;
const MAX_TEXT = 5000;
const MAX_NAMES = 50;
/** The characters of functions that are read, each with other values. */
const MAX_SIZE = 10_000_000;

export function pythonGuards({
  parts: names,
  called: { calledAs },
  filled: { filled, bodyOf },
  given: { readIn, codeIn, replacedIn },
  requests: { defaultsOf, requestTo },
  leads,
  isCallAt,
}: {
  parts: ReturnType<typeof pythonParts>;
  called: ReturnType<typeof pythonCalled>;
  filled: ReturnType<typeof pythonFilled>;
  given: ReturnType<typeof pythonGiven>;
  requests: ReturnType<typeof pythonRequests>;
  /** The names that may lead to an AI call. */
  leads: ReadonlySet<string>;
  /** Whether there is an AI call in a line. */
  isCallAt: (part: Part, line: Line) => boolean;
}) {
  let left = MAX_SIZE;
  const sizeOf = oncePer((part: Part) =>
    part.lines.reduce((n, l) => n + l.text.length, 1)
  );
  /** What a function gets from the call at the start of some code. */
  const readCall = (
    code: string,
    valueOf: (code: string) => Nothing,
    membersOf: (code: string) => Values = () => new Map()
  ): ((part: Part) => Values) => {
    const pieces = piecesOf(insideOf(code, code.indexOf('(')));
    if (pieces.some((piece) => /^\s*\*/.test(piece))) return () => new Map();
    const given = pieces.map((piece) => {
      const [key, name] = /^\s*(\w+)\s*=(?!=)/.exec(piece) ?? [''];
      const own = piece.slice(key.length);
      return { name, value: valueOf(own), members: membersOf(own.trim()) };
    });
    return (part) => {
      const values = new Map(defaultsOf(part));
      const all = [...values.keys()];
      for (const [i, { name = all[i], value, members }] of given.entries()) {
        if (name) values.set(name, value);
        for (const [m, held] of name ? members : [])
          values.set(`${name}.${m}`, held);
      }
      return values;
    };
  };
  /** The number that a name of the product stands for. */
  const numberOf = (part: Part, name: string): number | null => {
    const [value, ...others] = names.resolve(part, name)?.parts ?? [];
    if (value?.kind !== 'value' || others.length > 0) return null;
    const [line, ...more] = value.lines;
    const own = more.length === 0 && SETS.exec(filled(value, line))?.[2];
    return own && /^\s*\d{1,9}\s*$/.test(own) ? Number(own) : null;
  };
  const readFor = ({ part, values }: State) =>
    readNothing(
      (name) => values.get(name) ?? null,
      (name) => values.get(name),
      (name) => (values.has(name) ? null : numberOf(part, name))
    );
  /** The functions that give nothing. */
  const givingIn = ({ values, members }: State): Values =>
    new Map(
      members
        .filter((key) => key.endsWith('()'))
        .map((key) => [key, values.get(key)!])
    );
  /** The members of what a name holds. */
  const membersIn = ({ values, members }: State, name: string): Values =>
    new Map(
      members
        .filter((key) => key.startsWith(`${name}.`))
        .map((key) => [key.slice(name.length + 1), values.get(key)!])
    );
  /** The members of an object that a test makes: `Question(text="")`. */
  const madeIn = (part: Part, code: string): Values => {
    const text = codeIn(part, code) ?? code;
    const name = /^[\w.]+(?=\()/.exec(text)?.[0];
    const [made] = name ? calledAs(part, name) : [];
    return made?.kind === 'class'
      ? readCall(text, readIn(part).valueOf)(made)
      : new Map();
  };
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
  const readLine = (line: Line, state: State): End => {
    const { text } = line;
    const { part, depth } = state;
    const isCall = isCallAt(part, line);
    const found = foundIn(line);
    if (text.length > MAX_TEXT || found.length > MAX_NAMES) return 'call';
    for (const own of found) {
      const { use } = own;
      const name = [use.root, ...use.chain].join('.');
      const all = use.isCalled ? calledAs(part, name) : [];
      const isLeading = doesLead(part, use) || (isCall && use.isCalled);
      if (!isLeading && all.length === 0) continue;
      if (isLeftOut(text, own, state)) {
        state.isCut ||= isLeading;
        continue;
      }
      const valuesFor =
        all.length > 0 &&
        readCall(text.slice(use.at, own.end), readFor(state).valueOf, (code) =>
          membersIn(state, code)
        );
      const ends = valuesFor
        ? all.map((p) =>
            endOf(p, new Map([...valuesFor(p), ...givingIn(state)]), depth + 1)
          )
        : [];
      if (ends.length > 0 && ends.every((e) => e === 'error')) return 'error';
      if (!isLeading) continue;
      if (ends.length === 0 || ends.includes(null)) return 'call';
      state.isCut = true;
    }
    const [, claim] = /^\s*assert\b([\s\S]*)$/.exec(text) ?? [];
    const asked = claim && (cutAt(claim, /,/)?.[0] ?? claim);
    if (asked && readFor(state).truthOf(asked) === false) return 'error';
    if (FAILS.test(text)) return 'error';
    if (/^\s*return\b/.test(text)) return 'left';
    if (/^\s*(?:break|continue)\b/.test(text)) return 'round';
    const [, name, value] = SETS.exec(text) ?? [];
    const given = name ? readFor(state).valueOf(value) : null;
    forget(text, state);
    if (name) state.values.set(name, given);
    if (name && MAKES.test(value)) state.made.add(name);
    return null;
  };
  const forget = (text: string, { part, values, members, made }: State) => {
    // `fill(texts)`; `total = fill(texts)` of the product, but not `len(texts)`.
    const run = text.replace(START, '').replace(/^await\s+/, '');
    const fills =
      CALLS.test(text) ||
      (CALLS.test(run) && calledAs(part, run.split('(')[0].trim()).length > 0);
    const handed = fills ? (run.match(NAME) ?? []) : [];
    for (const name of handed) if (made.has(name)) values.set(name, null);
    const targets = TARGETS.exec(text)?.[0] ?? '';
    const changed = [
      ...[...text.matchAll(FILLS), ...text.matchAll(AS)].map((m) => m[1]),
      ...(targets.match(NAME) ?? []),
    ];
    for (const name of changed) values.set(name, null);
    for (const key of members)
      if (
        [...changed, ...handed].includes(key.split('.')[0]) ||
        targets.includes(key)
      )
        values.set(key, null);
  };
  /** Reads what may run, or may not. */
  const readMaybe = (body: readonly Statement[], state: State): End => {
    const copy = { ...state, values: new Map(state.values) };
    left -= copy.values.size;
    if (left < 0 || readBody(body, copy) === 'call') return 'call';
    for (const [name, value] of copy.values)
      if (value !== state.values.get(name)) state.values.set(name, null);
    return null;
  };
  const readBody = (body: readonly Statement[], state: State): End => {
    const { part } = state;
    const cut = (inside: readonly Statement[]) =>
      void (state.isCut ||= leadsIn(part, inside));
    for (let i = 0; i < body.length; i++) {
      const { word, line, body: inside } = body[i];
      let end = readLine(line, state);
      if (end) return end;
      const next = (words: RegExp) => {
        const arms: Statement[] = [];
        while (words.test(body[i + 1]?.word)) arms.push(body[++i]);
        return arms;
      };
      if (word === 'if') {
        let [isOver, isMaybe] = [false, false];
        for (const arm of [body[i], ...next(/^el(?:if|se)$/)]) {
          if (arm.word === 'elif' && !isOver)
            if (readLine(arm.line, state) === 'call') return 'call';
          const code = CONDITION.exec(arm.line.text)?.[1];
          const is = arm.word === 'else' || readFor(state).truthOf(code ?? '');
          if (isOver || is === false) cut(arm.body);
          else if (is === null || isMaybe) {
            isMaybe = true;
            end = readMaybe(arm.body, state);
          } else {
            isOver = true;
            end = readBody(arm.body, state);
          }
          if (end) return end === 'left' ? 'empty' : end;
        }
      } else if (word === 'for' || word === 'while') {
        const [, given, list] = LOOP.exec(line.text) ?? [];
        const code = list ?? CONDITION.exec(line.text)?.[1] ?? '';
        const is = readFor(state).truthOf(code);
        if (given) forget(`${given}=`, state);
        if (is === false) cut(inside);
        else if (readMaybe(inside, state)) return 'call';
      } else if (word === 'try') {
        end = readBody(inside, state);
        const [first, ...others] = next(/^except$/);
        if (end === 'error' && first) {
          end = readBody(first.body, state);
          if (end) return end === 'left' ? 'empty' : end;
        }
        if (end) return end;
        if (first && leadsIn(part, [first, ...others])) return 'call';
      } else if (word === 'match') {
        for (const one of inside) if (readMaybe(one.body, state)) return 'call';
      } else if (word) {
        end = readBody(inside, state);
        if (end) return end;
      }
    }
    return null;
  };

  /** Whether a function looks at how long something is. */
  const asksSize = oncePer((part: Part) =>
    part.lines.some((l) => ASKS_SIZE.test(l.text))
  );
  const known = new Map<Part, Map<string, 'empty' | 'error' | null>>();
  /** Whether a function surely leaves before a call, with some values; null when
   * it may come there. */
  const endOf = (
    part: Part,
    values: Values,
    depth = 0
  ): 'empty' | 'error' | null => {
    if (part.kind !== 'def' || depth > MAX_DEPTH) return null;
    const all = [...values.values()];
    if (!all.some((v) => isNothing(v) || (v && asksSize(part)))) return null;
    const ends = known.get(part) ?? new Map<string, 'empty' | 'error' | null>();
    known.set(part, ends);
    const key = JSON.stringify([...values]);
    const before = ends.get(key);
    if (before !== undefined) return before;
    // Functions that call each other come back here.
    ends.set(key, null);
    if ((left -= sizeOf(part)) < 0) return null;
    const state: State = {
      part,
      values: new Map(values),
      members: [...values.keys()].filter((key) => /[.(]/.test(key)),
      made: new Set(),
      isCut: false,
      depth,
    };
    const end = readBody(bodyOf(part), state);
    const isEmpty = end === 'empty' || (end !== 'call' && state.isCut);
    ends.set(key, end === 'error' ? end : isEmpty ? 'empty' : null);
    return ends.get(key)!;
  };

  /** The same for a class of data, which looks at its values when it is made. */
  const endOfFields = (part: Part, values: Values) => {
    const [looks] = names.memberOf(part, '__post_init__');
    const own = [...values].map(([name, v]) => [`self.${name}`, v] as const);
    return looks ? endOf(looks, new Map(own)) : null;
  };
  const isWaited = ({ isCalled, within }: Use) =>
    !isCalled && WAITS.test(within?.name ?? '');
  /** The functions that a call in a test runs, or that wait for an error. */
  const runBy = (part: Part, use: Use): Part[] =>
    use.isCalled || isWaited(use)
      ? calledAs(part, [use.root, ...use.chain].join('.'))
      : [];
  /** How they end with the values that they get there. */
  const endsFor = ({
    part,
    line,
    use,
    all,
  }: {
    part: Part;
    line: Line;
    use: Use;
    all: readonly Part[];
  }): ReturnType<typeof endOf>[] => {
    const text = all.length > 0 ? filled(part, line) : '';
    if (!text || text.length > MAX_TEXT) return [null];
    const code = text.slice(use.at);
    const valuesFor = readCall(
      isWaited(use) ? code.replace(/[,)]/, '(') : code,
      readIn(part).valueOf,
      (own) => madeIn(part, own)
    );
    const replaced = replacedIn(part);
    return all.map((p) => {
      const values = new Map([...valuesFor(p), ...replaced]);
      return p.kind === 'class' ? endOfFields(p, values) : endOf(p, values);
    });
  };

  return {
    doesLead,
    isWay,
    leadsIn,
    /** Whether a call in a test gives only values with which the product leaves
     * before an AI call. */
    isStopped: (part: Part, line: Line, use: Use): boolean => {
      const all = runBy(part, use).filter((p) => leads.has(nodeOf(p)));
      return endsFor({ part, line, use, all }).every((end) => end !== null);
    },
    /** Whether it makes no object with them, because of an error. */
    isUnmade: (part: Part, line: Line, use: Use): boolean => {
      const all = runBy(part, use);
      return (
        all.every((p) => p.kind === 'class' || p.name === '__init__') &&
        endsFor({ part, line, use, all }).every((end) => end === 'error')
      );
    },
    /** Whether a function that gets such a request turns it down. */
    isRefused: (part: Part, sent: Values): boolean => {
      const values = requestTo(part, sent);
      return !values || endOf(part, values) !== null;
    },
  };
}
