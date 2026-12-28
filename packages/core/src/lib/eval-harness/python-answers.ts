/**
 * Whether an eval does something with the answer that it asks for: it compares
 * it, fails by it, or gives it to something that may judge it. One that only
 * prints it, or keeps it, says nothing about it. Pure.
 */
import path from 'node:path';

import type { Line } from './python-blocks';
import {
  ADDS,
  type Followed,
  type Place,
  type pythonFollow,
  SELF,
  TARGETS,
} from './python-follow';
import { compares, doneBy, saysSomething } from './python-judging';
import { IMPORT } from './python-names';
import {
  addTo,
  oncePer,
  type Part,
  type pythonParts,
  type ReadFile,
} from './python-parts';
import { namesIn, nextSign } from './python-uses';

const FILE_NAME = /[\w-]\.[a-z]\w{1,7}$/;
const SETS = /^\s*(\w+)\b[^=(]*=(?!=)|\bas\s+(\w+)/g;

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

/** `res.status_code == 200` says nothing about the answer. */
const STATUS =
  /\.\s{0,9}(?:status(?:_code)?\s{0,9}(?:[=!<>]=|[<>]|in\b)|ok\b|is_success\b)/g;
/** Whether a line compares something other than the status of a request. */
const comparesText = (text: string): boolean => {
  const claim = text.slice(0, nextSign(text, 0, ','));
  const rest = claim.replace(STATUS, ' ');
  if (/\.\s*assert[A-Z]/.test(rest)) return !/\.\s*status/.test(rest);
  return compares(rest === claim ? rest : rest.replace(/^\s*assert\b/, ' '));
};

/** More names in one line, or more values for one name, no person wrote. */
const MAX_NAMES = 50;
const MAX_DEPTH = 5;

export function pythonAnswers({
  files,
  parts: names,
  follows: { follow, statementsOf },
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
  /** The lines that give something a name. */
  const setsIn = oncePer((part: Part) => {
    const by = new Map<string, Line[]>();
    for (const line of part.lines)
      for (const [, name, file] of line.text.matchAll(SETS))
        addTo(by, name ?? file, line);
    return by;
  });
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

  /** Whether a line of a function compares something, whatever it is. */
  const doesCompare = oncePer((part: Part) =>
    statementsOf(part).some(
      ({ line: { text }, word }) =>
        !/^\s*(?:if\s+__name__|raise)\b/.test(text) &&
        word !== 'for' &&
        comparesText(text)
    )
  );

  type Asked = Pick<
    Followed,
    'own' | 'fixtures' | 'isSource' | 'members' | 'effort'
  >;
  const look = ({ own, ...asked }: Asked) => {
    const ofEval = new Set([...own].map((p) => p.file));
    const members = new Set(asked.members);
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
    return follow({
      ...asked,
      own,
      endsAt: (place) => {
        const { use, end } = place.own;
        if (isCounted(place)) return true;
        if (use.at < place.target.length) return false;
        const how = use.isCalled ? `.${use.chain.at(-1)}(` : '';
        return saysSomething({
          ...place,
          own: place.line.text.slice(use.at, end),
          after: `${how}${place.after}`,
          isLength: place.calls[0]?.name === 'len',
          next: nextLine(place),
        });
      },
      endsIn: (place, { name, at }, called) => {
        if (called.some(asked.isSource)) return false;
        if (called.some((p) => p.kind !== 'value')) return null;
        const { part, line, own } = place;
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
    return { saying, known: new Map<string, boolean>() };
  });
  /** `together` are the tests that see what this one keeps outside of it. */
  return (asked: Asked, together: readonly Part[]): boolean => {
    const { isFound, isSeen, own, holds, members } = look(asked);
    if (isFound) return true;
    // It asks for the answer in another way, such as an address of the app.
    if (!isSeen) return own.some(doesCompare);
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
    const kept = [...members].filter(isKept);
    const values = [...holds].filter(
      (p) => p.kind === 'value' && isKept(p.name)
    );
    const { saying, known } = togetherIn(together);
    const all = [...kept, ...values.map((p) => p.name)];
    const key = all.sort().join();
    if (!known.has(key)) {
      const others = new Set(all.flatMap((name) => saying.get(name) ?? []));
      const isSource = (part: Part) => values.includes(part);
      const later = look({ ...asked, own: others, members: kept, isSource });
      known.set(key, later.isFound);
    }
    return known.get(key)!;
  };
}
