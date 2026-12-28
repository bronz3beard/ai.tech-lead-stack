/**
 * What a Python test gives the product: the names, lists and requests in it that
 * surely hold nothing, and the lines that never run because of one. Pure.
 */
import type { Line } from './python-blocks';
import {
  CALLS,
  CONDITION,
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
import { type Statement, withoutTypes } from './python-uses';

/** A longer way, a longer line or more values no person wrote. */
const MAX_DEPTH = 5;
const MAX_TEXT = 5000;
const MAX_VALUES = 50;
/** `patch("app.db.load", …)`, `monkeypatch.setattr(db, "load", …)` */
const REPLACES = /\b(?:patch(?:\s*\.\s*object)?|setattr)\s*\(/g;
/** `return_value=[]`, `lambda *_: []` */
const GIVES =
  /^\s*(?:return_value\s*=|(?:new\s*=\s*)?lambda\b[^:]*:)([\s\S]*)$/;
/** `assert res.status_code == 401`, `self.assertEqual(res.status_code, 403)` */
const WANTS_STATUS =
  /^\s*(?:assert\b|self\s*\.\s*assert)[\s\S]*\bstatus(?:_code)?\b/;
/** The app turns a request down before it does anything. */
const TURNED_DOWN = /(?<!\d)4(?:0[01349]|13|15|22)(?!\d)/;
const REQUESTS = /\.\s*(?:get|post|put|patch|delete|request)\s*\(/;
/** `json={…}`, `data=json.dumps({…})`, `client.post("/ask", {…})` */
const SENDS =
  /(?:\b(?:json|data|params)\s*=|\.\s*(?:get|post|put|patch)\s*\([^,{]*,)\s*(?:json\s*\.\s*dumps\s*\(\s*)?(?=\{)/;
/** An argument of a request that is no part of what it sends. */
const NO_BODY = /^\s*(?:headers|cookies|auth|timeout|follow_redirects)\s*=/;

export function pythonGiven({
  parts: names,
  filled: { filled, bodyOf },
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
  /** The code that gives a name in a test what it holds. */
  const codeIn = (part: Part, name: string): string | null => {
    const codes = givenIn(part).get(name);
    return codes?.length === 1 ? codes[0].trim() : null;
  };
  /** The functions that a test replaces by one that gives nothing, as
   * `patch("app.db.load", return_value=[])` does: `load()` and `db.load()`. */
  const replacedIn = oncePer((part: Part): Values => {
    const { valueOf } = readIn(part);
    const replaced: Values = new Map();
    for (const line of part.lines)
      for (const call of line.text.length > MAX_TEXT
        ? []
        : line.text.matchAll(REPLACES)) {
        const open = call.index + call[0].length - 1;
        const all = piecesOf(insideOf(filled(part, line), open));
        const value = all.map((p) => GIVES.exec(p)?.[1]).find(Boolean);
        const gives = value ? valueOf(value) : null;
        if (!gives) continue;
        const text = names
          .textsIn(part, line)
          .find((t) => t.at > line.at + open)?.text;
        const path = text?.split('.') ?? [];
        const own = path.length > 1 ? path : [...all[0].split('.'), ...path];
        const [of, name] = own.slice(-2).map((n) => n.trim().toLowerCase());
        for (const key of [`${name}()`, `${of}.${name}()`])
          replaced.set(key, gives);
      }
    return replaced;
  });
  /** Where the statements of a test start that never run: in a loop over
   * nothing, and in a test for each case of none. */
  const idleIn = oncePer((part: Part): ReadonlySet<number> => {
    const { truthOf } = readIn(part);
    const idle = new Set<number>();
    const read = (body: readonly Statement[], isIn: boolean) => {
      for (const { line, body: inside } of body) {
        if (isIn) idle.add(line.at);
        const { text } = line;
        const code =
          inside.length > 0 && text.length <= MAX_TEXT
            ? (LOOP.exec(text)?.[2] ?? CONDITION.exec(text)?.[1])
            : undefined;
        const isNever = !!code && truthOf(code) === false;
        read(inside, isIn || isNever);
      }
    };
    const hasNoCase = part.lines.some((line) =>
      /^\s*@[\w.\s]*\bparametrize\s*\([^,]*,\s*[[(]\s*[\])]/.test(line.text)
    );
    read(bodyOf(part), hasNoCase);
    return idle;
  });

  /** What a request in a line sends; null when that cannot be told. */
  const requestIn = (part: Part, line: Line): Values | null => {
    const text = filled(part, line);
    const from = SENDS.exec(text);
    if (!from) {
      const call = /\.\s*(?:post|put|patch)\s*(?=\()/.exec(text);
      const all = call && insideOf(text, call.index + call[0].length);
      const isBare =
        all &&
        piecesOf(all)
          .slice(1)
          .every((p) => NO_BODY.test(p));
      return isBare ? new Map() : null;
    }
    const texts = names.textsIn(part, line);
    const { valueOf } = readIn(part);
    const values: Values = new Map();
    let at = from.index + from[0].length + 1;
    let next = 0;
    for (const piece of insideOf(text, at - 1).split(/(?<=,)/)) {
      const [key] = /^\s*["'][^"']*["']\s*:/.exec(piece) ?? [];
      const value = valueOf(piece.slice(key?.length).replace(/,$/, ''));
      if (/\S/.test(piece) && !key) return null;
      while (texts[next]?.at < line.at + at) next++;
      if (key) values.set(texts[next].text, value);
      at += piece.length;
    }
    return values;
  };
  /** Whether a test gives each of its parameters a value: it takes no fixture. */
  const isGiven = (part: Part, head: Line): boolean =>
    withoutTypes(head.text).parameters.every(
      (name) => name === 'self' || givenIn(part).has(name)
    );
  /** Whether a test wants each of its requests to be turned down. */
  const isTurnedDown = oncePer((part: Part): boolean => {
    const wanted = part.lines.filter((l) => WANTS_STATUS.test(l.text));
    const asked = part.lines.filter(
      (l) =>
        REQUESTS.test(l.text) &&
        names.textsIn(part, l).some((t) => /^(?:https?:\/)?\//.test(t.text))
    );
    return (
      wanted.length > 0 &&
      asked.length <= wanted.length &&
      wanted.every((l) => TURNED_DOWN.test(l.text) && !l.text.includes('!=')) &&
      !part.lines.some((l) => /\bside_effect\b/.test(l.text))
    );
  });
  return {
    isGiven,
    isTurnedDown,
    readIn,
    codeIn,
    replacedIn,
    idleIn,
    requestIn,
  };
}
