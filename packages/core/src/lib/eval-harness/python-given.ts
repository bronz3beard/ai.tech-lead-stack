/**
 * What a Python test gives the product: the names and lists in it that surely
 * hold nothing. Pure.
 */
import {
  CALLS,
  FILLS,
  LOOP,
  MAKES,
  NAME,
  type pythonFilled,
  SETS,
  type Values,
} from './python-filled';
import {
  insideOf,
  type Nothing,
  piecesOf,
  readNothing,
} from './python-nothing';
import { addTo, oncePer, type Part, type pythonParts } from './python-parts';

/** A longer way, a longer line or more values no person wrote. */
const MAX_DEPTH = 5;
const MAX_TEXT = 5000;
const MAX_VALUES = 50;

export function pythonGiven({
  parts: names,
  filled: { filled },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
}) {
  /** What the names in a function of a test may be: each piece of code. */
  const givenIn = oncePer((part: Part) => {
    const given = new Map<string, string[]>();
    /** The parts of a list; `?` for one that is no list here. */
    const listOf = (code = '') =>
      /^\s*[([]/.test(code)
        ? piecesOf(insideOf(code, code.search(/\S/)))
        : ['?'];
    for (const line of part.lines) {
      const text = filled(part, line);
      if (/^\s*@[\w.\s]*\bparametrize\s*\(/.test(text)) {
        const own = names.textsIn(part, line)[0]?.text.match(/\w+/g) ?? [];
        const cases = listOf(piecesOf(insideOf(text, text.indexOf('(')))[1]);
        for (const one of cases) {
          const param = /^\s*(?:pytest\s*\.\s*)?param\s*(?=\()/.exec(one)?.[0];
          const all = param
            ? listOf(one.slice(param.length))
            : own.length > 1
              ? listOf(one)
              : [one];
          for (const [i, name] of own.entries())
            addTo(given, name, all[i] ?? '?');
        }
        continue;
      }
      const [, name, value] = SETS.exec(text) ?? [];
      const isLong = text.length > MAX_TEXT;
      if (name) addTo(given, name, isLong ? '?' : value);
      if (isLong) continue;
      const [, each, list] = LOOP.exec(text) ?? [];
      for (const one of each ? listOf(list) : [])
        addTo(given, each.trim(), one);
      const changed = [
        ...(/^\s*\w+(?=\s*[-+*/|&%]=)/.exec(text) ?? []),
        ...[...text.matchAll(FILLS)].map((m) => m[1]),
        ...(CALLS.test(text) ? (text.match(NAME) ?? []) : []).filter((n) =>
          given.get(n)?.some((code) => MAKES.test(code))
        ),
      ];
      for (const one of changed) addTo(given, one.trim(), '?');
    }
    return given;
  });
  const valuesOf = oncePer((_: Part): Values => new Map());
  /** What a name in a test holds. */
  const valueIn = (part: Part, name: string, depth = 0): Nothing => {
    const known = valuesOf(part);
    const before = known.get(name);
    if (before !== undefined) return before;
    // A name that is made of itself comes back here.
    known.set(name, null);
    const [value, ...others] = names.resolve(part, name)?.parts ?? [];
    const isValue = value?.kind === 'value' && others.length === 0;
    const from = isValue ? value : part;
    const codes = givenIn(from).get(name) ?? ['?'];
    if (depth > MAX_DEPTH || codes.length > MAX_VALUES) return null;
    const { valueOf } = readNothing((n) => valueIn(from, n, depth + 1));
    const all = codes.map((code) => valueOf(code));
    const kinds = new Set(all.flatMap((v) => v ?? []));
    known.set(name, all.includes(null) ? null : [...kinds]);
    return known.get(name)!;
  };
  const readIn = (part: Part) => readNothing((name) => valueIn(part, name));
  return { readIn };
}
