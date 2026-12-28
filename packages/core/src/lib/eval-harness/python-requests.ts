/**
 * What a function of a Python product gets when it is called with less than it
 * takes, or with a request: its parameters, and the members of a class that it
 * takes, as those of `text: str = ""`. Pure.
 */
import { DEF, type pythonFilled, SETS, type Values } from './python-filled';
import {
  insideOf,
  isNothing,
  type Kind,
  piecesOf,
  readNothing,
} from './python-nothing';
import { oncePer, type Part, type pythonParts } from './python-parts';

/** A request without one is turned down. */
const LIMITS = /\b(?:min_length|min_items|constr|NonEmpty\w*)\b/;
/** `text: str`, `text: str = Field(...)`: it has to be there. */
const IS_NEEDED = /^[^=]*$|=\s*\w+\(\s*\.\.\./;
/** A parameter that is the whole request; Django gives it no type. */
const IS_WHOLE =
  /:\s*(?:\w+\.)*(?:[dD]ict|Mapping|Any|Request|HttpRequest)\b|^\s*request\s*$/;
/** More members no person wrote. */
const MAX_FIELDS = 100;

/** A name as it may also be sent: `maxWords` for `max_words`. */
const plain = (name: string) => name.replaceAll('_', '').toLowerCase();

export function pythonRequests({
  parts: names,
  filled: { filled },
}: {
  parts: ReturnType<typeof pythonParts>;
  filled: ReturnType<typeof pythonFilled>;
}) {
  /** The members of a class with a type, as those of a request or a dataclass. */
  const fieldsOf = oncePer((part: Part) => {
    const { valueOf } = readNothing(() => null);
    const lines = [...names.familyOf(part)]
      .reverse()
      .flatMap((p) =>
        p.lines
          .filter((l) => /^\s*\w+\s*:/.test(l.text))
          .map((l) => ({ text: l.text, code: filled(p, l) }))
      );
    return new Map(
      lines.slice(0, MAX_FIELDS).map(({ text, code }) => [
        /\w+/.exec(text)![0],
        {
          isNeeded: IS_NEEDED.test(text) && !/\balias\b/.test(text),
          isLimited: LIMITS.test(text),
          value: valueOf(SETS.exec(code)?.[2] ?? '?'),
        },
      ])
    );
  });
  /** What the parameters of a function hold when they are not given, and the
   * members of an object that a class makes. */
  const defaultsOf = oncePer((part: Part): Values => {
    if (part.kind === 'class')
      return new Map([...fieldsOf(part)].map(([n, { value }]) => [n, value]));
    const head = part.lines.find((l) => DEF.test(l.text));
    const text = head ? filled(part, head) : '()';
    const read = readNothing(() => null);
    return new Map(
      piecesOf(insideOf(text, text.indexOf('(')))
        .map((piece) => piece.split(/=(?!=)([\s\S]*)/))
        .filter(([name]) => /^\s*\w+\s*$/.test(name))
        .filter(([name]) => !/^\s*(?:self|cls)\s*$/.test(name))
        .map(([name, value]) => [
          name.trim(),
          value === undefined ? null : read.valueOf(value),
        ])
    );
  });
  /** How a function takes a request: as a whole, or by the members of a class of
   * the product. */
  const requestOf = oncePer((part: Part) => {
    const head = part.lines.find((l) => DEF.test(l.text))?.text ?? '';
    const pieces = piecesOf(insideOf(head, head.indexOf('(')));
    const bodies = pieces.flatMap((piece) => {
      const [, name, type] = /^\s*(\w+)\s*:([^=]*)$/.exec(piece) ?? [];
      const own = /\bDepends\b/.test(type) ? null : type?.match(/\w+/g);
      const [fields] = (own ?? [])
        .flatMap((n) => names.lookUp(part.file, n).parts)
        .filter((p) => p.kind === 'class')
        .map(fieldsOf);
      return fields?.size > 0 ? [{ name, fields }] : [];
    });
    const body = bodies.length === 1 ? bodies[0] : null;
    const parameters = pieces.map((piece) => {
      const name = /\w+/.exec(piece)?.[0] ?? '';
      return { name, isWhole: IS_WHOLE.test(piece) || body?.name === name };
    });
    return { isLimited: LIMITS.test(head), parameters, body };
  });

  /** What a function gets with such a request; null when it is turned down. */
  const requestTo = (part: Part, sent: Values): Values | null => {
    const { isLimited, parameters, body } = requestOf(part);
    const all = [...sent.values()];
    const isEmpty = all.every(isNothing);
    if (isEmpty && all.length > 0 && isLimited) return null;
    const kinds = all.length > 0 ? all.flatMap((v) => v ?? []) : ['none'];
    const whole = isEmpty ? kinds.map((k) => `in-${k}` as Kind) : null;
    const values: Values = new Map([['request', whole]]);
    for (const { name, isWhole } of parameters) {
      const other = isWhole ? whole : (defaultsOf(part).get(name) ?? null);
      values.set(name, sent.has(name) ? sent.get(name)! : other);
    }
    const by = new Map([...sent].map(([name, v]) => [plain(name), v]));
    for (const [name, field] of body?.fields ?? []) {
      const own = by.get(plain(name));
      if (
        own === undefined ? field.isNeeded : isNothing(own) && field.isLimited
      )
        return null;
      values.set(
        `${body!.name}.${name}`,
        own === undefined ? field.value : own
      );
    }
    return values;
  };
  return { defaultsOf, requestTo };
}
