/**
 * Whether an eval does something with the answer that it asks for: it compares
 * it, fails by it, or gives it to something that may judge it. One that only
 * prints it, or keeps it, says nothing about it. Pure.
 */
import path from 'node:path';

import type { Line } from './python-blocks';
import {
  ADDS,
  type Call,
  type Followed,
  type Given,
  listed,
  listOver,
  type Place,
  type pythonFollow,
  SELF,
  TARGETS,
  UNDER_KEY,
} from './python-follow';
import { compares, doneBy, saysSomething } from './python-judging';
import { IMPORT } from './python-names';
import { insideOf, outside, piecesOf } from './python-nothing';
import {
  addTo,
  oncePer,
  type Part,
  type pythonParts,
  type ReadFile,
} from './python-parts';
import { namesIn, nextSign } from './python-uses';
import {
  givesYesNo,
  isAnyText,
  isOnlyThere,
  type Judged,
  type Kind,
  readAnswer,
} from './python-weak';

const FILE_NAME = /[\w-]\.[a-z]\w{1,7}$/;

/** `confusion[(want, got)] += 1` */
const COUNTS = /^\s*[\w.]+\s*\[[\s\S]*\]\s*\+=/;

const AS = /\b(\w+)\s+as\s+(\w+)/g;
/** What a line calls when it does nothing else, so that nothing looks at what
 * the call gives. */
const onlyCall = (text: string, open: number): string | undefined => {
  if (/\S/.test(text.slice(nextSign(text, open + 1, ')') + 1)))
    return undefined;
  const name = text.slice(0, open).replace(/^\s*(?:await\s+)?/, '');
  return nextSign(name, 0, ' =,') === name.length ? name : undefined;
};

/** `re.compile(…)`, `TypeAdapter(…)`, and the method that is asked for. */
const MAKES =
  /\b(compile|TypeAdapter)\(([^()]{0,200})\)\s{0,9}(?:\.\s{0,9}\w+\s{0,9})?$/;
/** What an error gets is only shown. */
const RAISES = /^\s*raise\b/;
const ERROR = /(?:Error|Exception|Exit)$/;
/** The scorers that a package gets, and what they get the answer as. */
const SCORERS =
  /(?<![.\w])(?:scores|scorers?|evaluators?|metrics)\s{0,9}=\s{0,9}\[/;
const OUTPUT = /^(?:outputs?|actual|answer|response|result|completion)$/;

/** `res.status_code == 200` says nothing about the answer. */
const STATUS =
  /\.\s{0,9}(?:status(?:_code)?\s{0,9}(?:[=!<>]=|[<>]|in\b)|ok\b|is_success\b)/g;
/** What sends a request, and what its answer has besides the answer. */
const SENDS = ['post', 'get', 'put', 'patch', 'request', 'stream'];
const OF_REQUEST = /^(?:status(?:_code)?|ok|is_success|headers|elapsed)$/;
/** Whether a line compares something other than the status of a request. */
const comparesText = (text: string): boolean => {
  const claim = text.slice(0, nextSign(text, 0, ','));
  const rest = claim.replace(STATUS, ' ');
  if (/\.\s*assert[A-Z]/.test(rest)) return !/\.\s*status/.test(rest);
  return compares(rest === claim ? rest : rest.replace(/^\s*assert\b/, ' '));
};

/** `data["cases"]` */
const IS_UNDER_KEY = /^\s*[\w.]+\s*\[\s*[a-zA-Z]{0,2}["']/;

/** More names in one line, or more values for one name, no person wrote. */
const MAX_NAMES = 50;
const MAX_DEPTH = 5;
/** So much of what stands under a condition is read. */
const MAX_BODY = 1000;

export function pythonAnswers({
  files,
  parts: names,
  follows: {
    follow,
    statementsOf,
    parametersOf,
    setsIn,
    setAt,
    callOf,
    callBehind,
  },
}: {
  files: ReadonlyMap<string, ReadFile>;
  parts: ReturnType<typeof pythonParts>;
  follows: ReturnType<typeof pythonFollow>;
}) {
  const nextLine = ({ part, line }: Place) => {
    const from = line.at + line.text.length;
    const { code } = files.get(part.file)!.lexed;
    return /^\s*[^\n]*/.exec(code.slice(from, from + 300))![0];
  };
  /** The lines that belong to a line: those below it that stand further in, or
   * what stands behind its `:`. */
  const bodyBelow = ({ part, line }: Place) => {
    const { code } = files.get(part.file)!.lexed;
    const from = line.at + line.text.length;
    const below = code.slice(from, from + MAX_BODY);
    if (/^[^\n]*\S/.test(below)) return /^[^\n]*/.exec(below)![0];
    const first = line.at + line.text.search(/\S/);
    const indent = first - 1 - code.lastIndexOf('\n', first);
    const lines = below.split('\n').filter((l) => /\S/.test(l));
    const end = lines.findIndex((l) => l.search(/\S/) <= indent);
    return lines.slice(0, end < 0 ? undefined : end).join('\n');
  };
  /** What an import calls something else: `from rich import print as show`. */
  const renamedIn = oncePer((file: string) => {
    const by = new Map<string, string>();
    for (const block of files.get(file)!.blocks)
      for (const { text } of block.lines)
        for (const [, name, as] of IMPORT.test(text) ? text.matchAll(AS) : [])
          by.set(as, name);
    return by;
  });
  const realName = ({ file }: Part, name: string) =>
    name.replace(/^\w+/, (root) => renamedIn(file).get(root) ?? root);
  /** Whether a line counts how often the answer comes with something else. */
  const isCounted = ({ line, found, own }: Place) => {
    const end = COUNTS.exec(line.text)?.[0].length ?? 0;
    return (
      own.use.at < end &&
      found.some(
        ({ use, piece }) =>
          use.at < end && piece.depth > 0 && use.root !== own.use.root
      )
    );
  };
  /** The files that name a file, by its last name. */
  const namedIn = oncePer((_: null) => {
    const by = new Map<string, Set<string>>();
    for (const [file, { lexed }] of files)
      for (const { text } of lexed.strings) {
        if (!FILE_NAME.test(text)) continue;
        const name = path.posix.basename(text);
        by.set(name, (by.get(name) ?? new Set()).add(file));
      }
    return by;
  });

  /** The lines of a function that compare something, whatever it is. */
  const comparing = oncePer((part: Part) =>
    statementsOf(part).filter(
      ({ line: { text }, word }) =>
        !/^\s*(?:if\s+__name__|raise)\b/.test(text) &&
        word !== 'for' &&
        comparesText(text)
    )
  );

  /** What a function that asks the model gives. */
  const kindOf = oncePer(({ name, lines }: Part): Kind =>
    givesYesNo(name, lines) ? 'part' : 'whole'
  );
  /** What the scorers that a package gets read the answer in; null when one of
   * them is not written here, or there is none. */
  const scorersIn = ({ part, line: { text } }: Place, open: number) => {
    const list = SCORERS.exec(text.slice(open));
    if (!list || open + list.index > nextSign(text, open + 1, ')')) return null;
    const inside = insideOf(text, open + list.index + list[0].length - 1);
    // A lambda has commas of its own.
    const all = piecesOf(inside).reduce<string[]>((done, piece) => {
      const before = done.at(-1);
      const isOpen = before && /^\s*lambda\b[^:]*$/.test(before);
      return isOpen
        ? [...done.slice(0, -1), `${before},${piece}`]
        : [...done, piece];
    }, []);
    const given = all.map((piece): Given | null => {
      const own = /^\s*lambda\b([^:]*):/.exec(piece)?.[1].match(/\w+/g);
      const [, name = '', open] = /^\s*(\w+)\s*(\()?/.exec(piece) ?? [];
      const runs = open ? callOf(part, name) : callBehind(part, name);
      const [to] = own
        ? [part]
        : [...runs, ...(names.resolve(part, piece.trim())?.parts ?? [])];
      if (!to || (!own && to.kind !== 'def')) return null;
      const by = own ?? parametersOf(to);
      const output = by.find((n) => OUTPUT.test(n)) ?? by[0];
      return output ? { part: to, name: output } : null;
    });
    const known = given.filter((g) => g !== null);
    return known.length > 0 && known.length === given.length ? known : null;
  };

  /** Whether a function is written in the repository. */
  const isOwn = (part: Part, name: string): boolean => {
    const [root, ...chain] = name.split('.');
    const use = { root, chain, isCalled: false, isUsed: true, within: null };
    const { parts } = names.partsFor(part, { ...use, at: 0 });
    return parts.some((p) => p.kind === 'def');
  };
  /** Whether a call asks an object that takes each text: a pattern such as
   * `re.compile(r"\S")`, or `TypeAdapter(str)`. */
  const takesAny = ({ part, line }: Place, { name, at }: Call): boolean => {
    const root = name.split('.')[0];
    const set = root ? setAt(part, root) : { part, line };
    if (!set) return false;
    const { text } = set.line;
    const made = MAKES.exec(root ? text : text.slice(0, at));
    if (!made || made[1] === 'TypeAdapter') return made?.[2].trim() === 'str';
    const [pattern, ...others] = names
      .textsIn(set.part, set.line)
      .filter((s) => s.at >= set.line.at + made.index);
    return !!pattern && (!root || others.length === 0) && isAnyText(pattern);
  };

  type Asked = Pick<
    Followed,
    'own' | 'fixtures' | 'isSource' | 'kindOf' | 'members' | 'effort'
  >;
  /** `isSent`: what is followed comes from a request. */
  const look = ({ own, isSent, ...asked }: Asked & { isSent?: boolean }) => {
    const ofEval = new Set([...own].map((p) => p.file));
    const members = new Set([...(asked.members ?? [])].map(([name]) => name));
    /** What the eval keeps under the key of a dict. */
    const keys = new Map<string, Set<Kind>>();
    const keep = (name: string, kind: Kind) =>
      void keys.set(name, (keys.get(name) ?? new Set()).add(kind));
    /** Whether something depends on there being an answer. */
    let isAsked = false;
    /** Whether a name stands for something that gives the answer. */
    const gives = (part: Part, { use }: Place['own']) =>
      members.has(use.chain.at(-1) ?? '') ||
      names.partsFor(part, use).parts.some(asked.isSource);
    const written = new Map<Line, boolean>();
    /** Whether what a line writes to a file is there for another program. */
    const isWrittenFor = (part: Part, line: Line, depth = 0): boolean => {
      const before = written.get(line);
      if (before !== undefined || depth > MAX_DEPTH) return before ?? false;
      // Names that stand for each other come back here.
      written.set(line, false);
      const isRead = names.textsIn(part, line).some(({ text }) => {
        const by = namedIn(null).get(path.posix.basename(text)) ?? [];
        return [...by].some((f) => !ofEval.has(f));
      });
      const isFor =
        isRead ||
        namesIn(line.text)
          .slice(0, MAX_NAMES)
          .some(({ use: { root } }) =>
            [part, ...(names.resolve(part, root)?.parts ?? [])].some((p) =>
              (setsIn(p).get(root) ?? [])
                .slice(0, MAX_NAMES)
                .some((l) => isWrittenFor(p, l, depth + 1))
            )
          );
      written.set(line, isFor);
      return isFor;
    };
    /** Whether a line says something about the answer, whatever it is. */
    const isJudged = (place: Place): boolean => {
      const { use, end } = place.own;
      const how = use.isCalled ? `.${use.chain.at(-1)}(` : '';
      return saysSomething({
        ...place,
        own: place.line.text.slice(use.at, end),
        after: `${how}${place.after}`,
        isLength: place.calls[0]?.name === 'len',
        next: nextLine(place),
      });
    };
    const read = (place: Place) => {
      const { part, line, calls, target } = place;
      const calledAt = (open: number) => calls.find((c) => c.at === open)!;
      const strings = names.textsIn(part, line);
      const made = readAnswer({
        ...place,
        text: line.text,
        start: target.length,
        next: place.word && bodyBelow(place),
        keys,
        textIn: (from, to) =>
          strings.find((s) => s.at >= line.at + from && s.end <= line.at + to)
            ?.text,
        isRead: (open) => {
          const { called } = calledAt(open);
          return called.length > 0 && called.every((p) => p.kind === 'def');
        },
        doesHold: (open) => {
          const { name, called } = calledAt(open);
          return called.length > 0 || doneBy(realName(part, name)) === 'holds';
        },
        takesAny: (open) => takesAny(place, calledAt(open)),
        isMade: (open) => calledAt(open).called.some((p) => p.kind === 'class'),
        isOwn: (name) => isOwn(part, name),
        isPickedBy: place.kind === 'list' && place.kinds.has('picked'),
      });
      // `row["ok"] = bool(answer)`, `row["got"] += answer`
      const isKept = made.gives && /\]\s*[+|]?=\s*$/.test(target);
      const by = strings.filter((s) => s.end <= line.at + target.length);
      const isOne = !outside(target).includes(',');
      for (const [i, { text }] of by.entries())
        if (isKept && made.gives)
          made.keys.push([text, isOne && by[i + 1] ? 'row' : made.gives]);
      // `for row in data["rows"]:`
      if (place.kind === 'row' && IS_UNDER_KEY.test(listOver(place))) {
        const key = strings.find((s) => s.at >= line.at + place.own.end);
        if (key) made.keys.push([key.text, 'row']);
      }
      for (const [i, { name, at }] of calls.entries()) {
        const as = made.into[i];
        if (!as || !ADDS.test(name.split('.').at(-1)!)) continue;
        // `row.setdefault("got", answer)`
        const isSet = name.endsWith('.setdefault');
        const first = isSet && strings.find((s) => s.at > line.at + at);
        if (first) {
          made.keys.push([first.text, as]);
          made.into[i] = 'row';
        }
        // `row["runs"].append(answer)`
        const under = strings.findLast((s) => s.end <= line.at + at);
        if (under && UNDER_KEY.test(line.text.slice(0, at)))
          made.keys.push([under.text, listed(name, as)]);
      }
      for (const [name, kind] of made.keys) keep(name, kind);
      for (const { name, called } of made.spread.map(calledAt))
        for (const at of called.flatMap(parametersOf).slice(0, MAX_NAMES))
          for (const kind of keys.get(at) ?? [])
            made.each.push({ name, kind, at });
      return made;
    };
    const found = follow({
      ...asked,
      own,
      size: () => [...keys.values()].reduce((n, kinds) => n + kinds.size, 0),
      endsAt: (place) => {
        const { own, line, target, kind, rest, after, calls } = place;
        const [first] = [...rest, /^\s*\.\s*(\w+)/.exec(after)?.[1] ?? ''];
        if (isSent && OF_REQUEST.test(first))
          return {
            into: calls.map(() => null),
            over: null,
            gives: null,
            names: [],
          };
        if (isCounted(place)) return true;
        // `df.columns = ["q", "answer"]`
        if (kind === 'row' && /\.\s*columns\s*=\s*$/.test(target))
          for (const { text } of names.textsIn(place.part, line))
            keep(text, 'whole');
        if (own.use.at < target.length) return false;
        if (kind === 'part') return isJudged(place);
        const made = read(place);
        const isOnly = isOnlyThere(kind);
        if (made.isMore && (isOnly || isJudged(place))) return true;
        isAsked ||= made.isAsked;
        const ofPart = made.gives === 'part' || made.into.includes('part');
        const isLeft = ofPart && !isOnly && !RAISES.test(line.text);
        return (isLeft && isJudged(place)) || made;
      },
      endsIn: (place, { name, at }, called) => {
        if (called.some(asked.isSource)) return false;
        if (called.some((p) => p.kind !== 'value')) return null;
        const { part, line, own, kind } = place;
        if (isOnlyThere(kind)) return false;
        // `raise ValueError(f"no answer: {answer}")`
        if (RAISES.test(line.text) && ERROR.test(name)) return null;
        const scorers = scorersIn(place, at);
        isAsked ||= !!scorers;
        if (scorers) return scorers;
        const isFunction = !own.use.isCalled;
        const does = doneBy(realName(part, name), {
          isFunction,
          dropped:
            isFunction && gives(part, own)
              ? undefined
              : onlyCall(line.text, at),
        });
        if (does === 'writes') return isWrittenFor(part, line);
        return does === 'judges' ? true : null;
      },
    });
    const judged: Judged = found.isFound ? 'sure' : isAsked ? 'weak' : null;
    return { ...found, judged };
  };

  /** Whether an object is there for more than one function. */
  const isShared = (part: Part, name: string) =>
    SELF.test(name) || (names.resolve(part, name)?.parts.length ?? 0) > 0;
  /** The functions that say a word, of the tests that run together, and what is
   * known of answers that are kept for them. */
  const togetherIn = oncePer((tests: readonly Part[]) => {
    const saying = new Map<string, Part[]>();
    for (const part of tests)
      for (const word of new Set(
        part.lines.flatMap((l) => l.text.match(/\w+/g) ?? [])
      ))
        addTo(saying, word, part);
    return { saying, known: new Map<string, Judged>() };
  });
  /** `together` are the tests that see what this one keeps outside of it. */
  return (asked: Asked, together: readonly Part[]): Judged => {
    const { judged, isSeen, own, held } = look({ kindOf, ...asked });
    if (judged === 'sure') return judged;
    // It asks for the answer in another way, such as an address of the app.
    if (!isSeen) {
      if (!own.some((part) => comparing(part).length > 0)) return null;
      const members = SENDS.map((name): [string, Kind] => [name, 'whole']);
      const sent = look({ ...asked, members, isSent: true });
      const isAll = sent.own.every((part) =>
        comparing(part).every((s) => s.found.some((f) => sent.has(part, f)))
      );
      return sent.judged === 'weak' && isAll ? 'weak' : 'sure';
    }
    const [ofItself, outside] = [new Set<string>(), new Set<string>()];
    for (const part of asked.own) {
      if (part.kind !== 'def') continue;
      for (const { line, found } of statementsOf(part)) {
        const target = TARGETS.exec(line.text)?.[0] ?? '';
        for (const { use, end } of found) {
          const isAdded = ADDS.test(use.chain.at(-1) ?? '');
          if (!isAdded && use.at >= target.length) continue;
          const [name, ...more] = use.chain.slice(0, isAdded ? -1 : undefined);
          const isIn = isAdded || line.text[end - 1] === ']';
          if (!name) outside.add(use.root);
          // `self.answer = …`: no other test has it.
          else if (use.root === 'self' && !isIn) ofItself.add(name);
          else if (more.length === 0 && isShared(part, use.root))
            outside.add(name);
        }
      }
    }
    const isKept = (name: string) => outside.has(name) && !ofItself.has(name);
    const kept: [string, Kind][] = [];
    const values = new Map<Part, Kind>();
    for (const [kind, { members, parts }] of held) {
      for (const name of members) if (isKept(name)) kept.push([name, kind]);
      for (const p of parts)
        if (p.kind === 'value' && isKept(p.name))
          if (kind === 'part' || !values.has(p)) values.set(p, kind);
    }
    const { saying, known } = togetherIn(together);
    const all = [
      ...kept,
      ...[...values].map(([p, kind]): [string, Kind] => [p.name, kind]),
    ];
    const key = all
      .map((one) => one.join(' '))
      .sort()
      .join();
    if (!known.has(key)) {
      const others = new Set(all.flatMap(([name]) => saying.get(name) ?? []));
      const later = look({
        ...asked,
        own: others,
        members: kept,
        isSource: (part) => values.has(part),
        kindOf: (part) => values.get(part) ?? 'whole',
      });
      known.set(key, later.judged);
    }
    return known.get(key) ?? judged;
  };
}
