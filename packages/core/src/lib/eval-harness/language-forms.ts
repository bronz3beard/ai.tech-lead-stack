/**
 * Whether an eval fails when an answer does not have the form it wants, in the
 * languages that are not parsed: `json.Unmarshal` with its error,
 * `expect { JSON.parse(a) }.not_to raise_error`. Read with text patterns. Pure.
 */
import { childrenOf } from './language-expressions';
import type { Code } from './language-statements';

const READS =
  /decode|parse|deseriali|unmarshal|read(?:tree|value)|from_?(?:str|json)|json_?object|atoi|^(?:integer|float|int|double)$/i;
/** They read an answer that has a certain form, and fail on another one. */
export const isReader = (name: string) => READS.test(name);

/** What they are given may not fail: `assertDoesNotThrow(…)`, `NoError(t, …)` */
export const WANTS_NO_ERROR =
  /\b(?:not_to|to_not)\s+raise_error\b|\b\w*?(?:[nN]ot?|[nN]othing)_?(?:[tT]hrow|[rR]aised|Error|Exception)\w*|\bisNot\(throws|\bThrows\.Nothing\b|\bthrows:\s*Never\b|\breturnsNormally\b/;
/** `{:ok, _} = Jason.decode(a)`, `assert {:ok, data} = …` */
const MUST_READ = /^(?:assert\s[^=]*=(?![=~>])|\{:ok,\s*_\w*\}\s*=)/;
/** PHP: `json_decode($a) ?? throw …` */
const OR_ENDS = /(?:\?\?|\?:)\s*(?:throw|error|fatalError|fail)\b/;
/** Its block runs when that failed. */
const HAS_FAILED =
  /\berr\w*\s*!=\s*nil|^if\s+let\s+Err\b|^(?:guard|let)\b.*\belse\b/;
/** Kotlin: `runCatching { … }.onFailure { … }` */
const RESCUES = /\.(?:onFailure|getOrElse)\s?\{/;
const GO_ERROR = /\berr\w*\s*:?=(?!=)/;
const TAKES_APART = /^(?:[\w$][^=(]*=\s*|return\s+)?(?:case|match|switch)\b/;
const IS_FAILED_FORM =
  /^(?:case\s+)?(?:Err\b|\{:error\b|:error\b|\.failure\b|(?:_|else|default)\s*(?:$|[-=:]))/;
const TRIES = /^(?:[\w$][\w$ ]*=\s*)?(?:try|do|begin)\b/;
const CATCHES = /^(?:catch|rescue|on)\b/;
/** `catch (JsonException e)`, but not all that may fail in a program. */
const IS_OF_FORM = /json|pars|format|decod|serializ|syntax|argument/i;
/** What counts against the answer, or fails the test. */
const COUNTS =
  /\+\+|[-+]=|<<|=\s*false\b|^\s*false\b|\breturn\s+false\b|\bt\.(?:Error|Fatal)|\b(?:flunk|[aA]ssert\w*|\w*(?:[fF]ail|[wW]rong)\w*)\b/;
/** What ends a program on any error. */
const ENDS =
  /\breturn\b[^;\n]*\berr|(?<![.\w])error\(|\b(?:[eE]xit\w*|halt|[fF]atal\w*|panic|abort|die|raise|throw|bail)\b/;
/** Words in `if let Ok(v) =` and `final Reply v =` that hold nothing. */
const NO_NAME =
  /^(?:let|var|val|final|const|guard|if|case|ok|err|error|_.*|\p{Lu}.*)$/u;
/** No person writes more for an answer that cannot be read, or stands deeper. */
const MAX_BLOCK = 2_000;
const MAX_NESTED = 20;

/** Where a statement reads an answer. */
interface Read {
  code: Code;
  i: number;
  /** The statements that ask for an answer. */
  asks: ReadonlyMap<number, unknown>;
}
/** What runs when statement `i` cannot read the answer. */
function blocksOnFailure({ code, i, asks }: Read): string[] {
  const { statements, syntax, text, heads } = code;
  const own = statements[i];
  const cut = (from: number, to: number) =>
    text.slice(from, Math.min(to, from + MAX_BLOCK));
  const blockOf = (n: number) =>
    cut(statements[n + 1]?.at ?? text.length, statements[n].end);
  if (HAS_FAILED.test(own.text)) return [blockOf(i)];
  const next = own.last + 1;
  if (syntax === 'go' && GO_ERROR.test(own.text)) {
    // `if err != nil {`, `switch { case err != nil: … }`
    const ways = /^switch\b/.test(statements[next]?.text)
      ? childrenOf(statements, next)
      : [next];
    const failed = ways.find((n) => HAS_FAILED.test(statements[n]?.text));
    return failed === undefined
      ? []
      : [cut(statements[failed].at, statements[failed].end)];
  }
  if (TAKES_APART.test(own.text))
    return childrenOf(statements, i)
      .map((n) => statements[n])
      .filter((s) => IS_FAILED_FORM.test(s.text))
      .map((s) => cut(s.at, s.end).replace(IS_FAILED_FORM, ''));
  const around = statements[own.parent];
  if (RESCUES.test(around?.text ?? ''))
    return cut(own.end, around.end).split(RESCUES).slice(1);
  const blocks: string[] = [];
  let p = own.parent;
  for (let n = 0; p >= 0 && !heads.has(p) && n < MAX_NESTED; n++) {
    const { text: head, last, parent } = statements[p];
    const isOwn = ![...asks.keys()].some((ask) => ask > p && ask <= last);
    // Ruby: a `rescue` stands in its `begin`.
    const isIn = syntax === 'ruby';
    const of = isIn ? p : parent;
    let c = TRIES.test(head) ? (isIn ? p : last) + 1 : statements.length;
    for (; statements[c]?.parent === of; c = statements[c].last + 1) {
      const clause = statements[c].text;
      if (!CATCHES.test(clause) && !isIn) break;
      if (CATCHES.test(clause) && (isOwn || IS_OF_FORM.test(clause)))
        blocks.push(blockOf(c));
    }
    p = parent;
  }
  return blocks;
}

/** Whether the eval fails when statement `i` cannot read the answer. A program
 * that ends on any error, and uses what it read, does not check it by that. */
export function failsUnread({
  isShown,
  ...read
}: Read & {
  /** The statement itself shows what it reads. */
  isShown: boolean;
}): boolean {
  const { statements, syntax, text, heads } = read.code;
  const own = statements[read.i];
  const next = statements[own.last + 1]?.text ?? '';
  const around = statements[own.parent]?.text ?? '';
  if (WANTS_NO_ERROR.test(`${own.text}\n${around}`)) return true;
  if (MUST_READ.test(own.text)) return true;
  if (GO_ERROR.test(own.text) && WANTS_NO_ERROR.test(next)) return true;
  const blocks = blocksOnFailure(read);
  if (blocks.some((block) => COUNTS.test(block))) return true;
  if (!OR_ENDS.test(own.text) && !blocks.some((block) => ENDS.test(block)))
    return false;
  let fn = own.parent;
  for (let n = 0; fn >= 0 && !heads.has(fn) && n < MAX_NESTED; n++)
    fn = statements[fn].parent;
  const end = statements[fn]?.end ?? text.length;
  const rest = text.slice(own.at, Math.min(end, own.at + MAX_BLOCK));
  // What it reads into: `&reply`, `reply = …`, `Ok(reply) =>`
  const into = syntax === 'go' && /&(\w+)\s*\)/.exec(own.text)?.[1];
  const forms = TAKES_APART.test(own.text)
    ? childrenOf(statements, read.i)
        .map((n) => statements[n].text)
        .filter((form) => !IS_FAILED_FORM.test(form))
        .map((form) => form.replace(/(?:[-=]>|:\s)[\s\S]*/, ''))
    : [into || /^([^=]*)=/.exec(own.text)?.[1]];
  const names = forms
    .flatMap((form) => form?.match(/[\p{L}_]\w*/gu) ?? [])
    .filter((name) => !NO_NAME.test(name));
  return (
    !isShown &&
    names.every((name) => rest.split(new RegExp(`\\b${name}\\b`)).length < 3)
  );
}
