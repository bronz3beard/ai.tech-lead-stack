/**
 * Whether a test gives a function only an empty value, with which it may end
 * before it comes to the AI call, as in `if (text.isEmpty()) return "";`. For
 * the languages that are not parsed. Read with text patterns. Pure.
 */
import { around, conditionOf } from './language-expressions';
import { statementAt } from './language-shown';
import { type Code, closing, split } from './language-statements';
import { LEAVES } from './language-ways';

/** No person writes more of them: signs before the call in one function, signs
 * of its arguments. */
const MAX_SIZE = 20_000;
const MAX_ARGS = 4_000;

/** A parameter that may end a function when it is empty. */
export interface Stop {
  index: number;
  name: string;
  /** Those of all its parameters. */
  names: readonly string[];
}
/** Where a function is asked. */
interface Asked {
  code: Code;
  at: number;
  name: string;
  /** Those of the function that is asked. */
  stops: readonly Stop[];
}
/** The code is null in a language that is not read, such as Scala. */
type Open<T extends { code: Code }> = Omit<T, 'code'> & { code: Code | null };

/** `""`, `[]`, `[]string{}`, `String::new()`, `emptyList()`, `List.of()` */
const BLANK =
  /^(?:(?:new|const)\s+|&)*(?:(["'])(?:\s|\\[nrt])*\1(?:\.\w+\(\))?|(?:<[^<>]*>)?\[\](?:[\w.]+\{\})?|%?\{\}|(?:\w+\.)?empty\w*(?:<[^<>]*>)?\(\)|(?:List|Set|Map)\.of\(\)|(?:String|Vec|HashMap)(?:::|\.)new(?:\(\))?|[sS]tring\.Empty|vec!\[\]|String\(\)|array\(\)|Array\.Empty<\w+>\(\)|\w*List<[^<>]*>\(\))$/;
/** `text.isEmpty()`, `text == ""`, `len(text) == 0`, `text.length < 3` */
const HOLDS_FOR_BLANK =
  /^(?![\s\S]*(?:!|not|non))[\s\S]*(?:empty|blank|white|==\s*(?:""|'')|(?:len|size|count)[\s\S]*(?:==\s*0|<))/i;
const THROWS =
  /\b(?:throw|raise|panic!?|abort|bail!|ensure!|fatalError|error)(?!\w)/;

/** Whether a function may end before `at` when one parameter is empty. */
function mayEnd({
  code,
  fn,
  at,
  name,
}: {
  code: Code;
  /** Its header, a statement. */
  fn: number;
  at: number;
  name: string;
}): boolean {
  const { statements } = code;
  const i = statementAt(code, at);
  if (at - statements[fn].at > MAX_SIZE) return true;
  const outer = [i, ...around(statements, i)];
  const isAbout = (text: string) =>
    [...text.matchAll(/(?<![\w.@])[\p{L}_]\w*/gu)].some((m) => m[0] === name);
  const mayHold = (test: string) =>
    split(test.replace(/&&|\|\||\bor\b/g, ',')).some(
      (part) => isAbout(part) && HOLDS_FOR_BLANK.test(part)
    );
  for (let n = fn + 1; n < i; n++) {
    const { text, at: from, end, parent } = statements[n];
    if (!outer.includes(parent) || outer.includes(n) || !isAbout(text))
      continue;
    const c = conditionOf(code, n);
    const own = [code.text.slice(from, end), ...(c?.branch ?? [])];
    const leaves = own.some((x) => LEAVES.test(x) || THROWS.test(x));
    if (c?.isIf && leaves && mayHold(c.test)) return true;
  }
  return false;
}

/** The arguments of what is asked, as they are written. */
function argumentsAt({ code, at, name }: Omit<Asked, 'stops'>): string[] {
  const { text, lexed, syntax } = code;
  const out: string[] = [];
  const start =
    /^[?!]?(?:\s*<[^<>()]*>)?(?:\s*\.\s*(?:call|invoke|Invoke))?\s*\.?(\()?/.exec(
      text.slice(at + name.length, at + name.length + 300)
    )!;
  const own = code.statements[statementAt(code, at)];
  if (!own || (!start[1] && !/^(?:ruby|elixir)$/.test(syntax))) return out;
  // `"" |> Ask.ask()`
  const piped = /([^|=(\n]*)\|>\s*[\w.]*$/.exec(
    lexed.uncommented.slice(Math.max(0, at - 200), at)
  )?.[1];
  if (piped !== undefined) out.push(piped.trim());
  let from = at + name.length + start[0].length;
  const end = Math.min(own.end, from + MAX_ARGS);
  for (let i = from, depth = 0; i <= end; i++) {
    const isEnd = i === end || (depth === 0 && ')]}'.includes(text[i]));
    if (isEnd || (depth === 0 && text[i] === ',')) {
      out.push(lexed.uncommented.slice(from, i).trim());
      from = i + 1;
    }
    if (isEnd) break;
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i])) depth--;
  }
  return out;
}
const LABEL = /^(\w+)\s*(?::(?!:)|=(?!=))\s*/;

/** The argument for a parameter, by its name or its place; '' without one. */
function valueOf(
  all: readonly string[],
  q: Pick<Stop, 'index' | 'name' | 'names'>
) {
  const labelOf = (text = '') => LABEL.exec(text)?.[1] ?? '';
  const own = all.find((a) => labelOf(a) === q.name) ?? all[q.index] ?? '';
  const label = labelOf(own);
  const isOther = label !== q.name && q.names.includes(label);
  return isOther ? '' : own.replace(LABEL, '');
}
/** Whether what is asked gets only empty values with which it may end. */
export function getsNothing({ stops, code, ...at }: Open<Asked>): boolean {
  const all = code && stops.length > 0 ? argumentsAt({ code, ...at }) : [];
  return stops.some(({ index, name, names }) => {
    const value = valueOf(all, { index, name, names });
    return BLANK.test(value);
  });
}

/** The parameters of the function around `at` that may end it before that. */
export function stopsOf({
  code,
  at,
}: Open<Pick<Asked, 'code' | 'at'>>): Stop[] {
  if (!code) return [];
  const { statements, heads } = code;
  const i = statementAt(code, at);
  if (i < 0) return [];
  const fn = [i, ...around(statements, i)].find((n) => heads.has(n));
  const head = fn === undefined ? undefined : heads.get(fn);
  if (fn === undefined || !head) return [];
  const names = head.params.map((p) => p.name);
  return names
    .map((name, index) => ({ index, name, names }))
    .filter(({ name }) => mayEnd({ code, fn, at, name }));
}
