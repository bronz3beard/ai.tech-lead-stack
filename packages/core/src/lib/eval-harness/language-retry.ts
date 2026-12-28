/**
 * Whether a wrong answer is asked for again, in the languages that are not
 * parsed. Three listed forms: a counted loop, a retry library, a second call
 * after the error of the check. Each has to hold the call and the check of its
 * answer, and to send the same again. Pure.
 */
import {
  bodyOf,
  handsOn,
  isCounted,
  isKept,
  LEAVES,
  LIBRARY,
  runsInPlace,
  type Show,
} from './language-answer';
import {
  armsOf,
  around,
  assignmentIn,
  boundIn,
  callsIn,
  childrenOf,
  conditionOf,
  holds,
  pathsIn,
  PLAIN,
  rootOf,
  topOf,
  withNumbers,
} from './language-expressions';
import { isWrap } from './language-options';
import { closing, type Code, type Fn } from './language-statements';

/** One place that asks: the model call, or a call of the function around it. */
export interface Asked {
  code: Code;
  fn: Fn | undefined;
  /** The statement, the name of the call in it, and what the call is given. */
  at: number;
  name: string;
  args: string;
  shows: readonly Show[];
  /** It calls a function that holds the model call and its check. */
  isWhole: boolean;
}

/** What readers and validators raise for a wrong answer, and what covers it. */
const OF_ANSWER =
  /^(?:Exception|BaseException|StandardError|Throwable|RuntimeException|ValueError|ValidationError|JSONDecodeError|JsonException|JSONException|JsonProcessingException|JacksonException|SerializationException|DecodingError|FormatException|ParserError|ValidationException|ConstraintViolationException)$/;
const ALL = /^(?:Exception|BaseException|StandardError|Throwable)$/;
const OF_NETWORK =
  /^(?:(?:API|OpenAI|Anthropic|Http|HTTP|Socket|URL|Faraday|Request|Client)\w*|\w*(?:Rate_?Limit|Time_?[oO]ut|Connect(?:ion)?)\w*)$/;
/** The names of errors; `Faraday::Error` is a `FaradayError`. */
const errorsIn = (text: string): string[] =>
  [...text.matchAll(/(?<![\w:])(?:(\w+)::)*([A-Z]\w*[a-z]\w*)/g)]
    .map(([, of = '', name]) => (name === 'Error' ? of + name : name))
    .filter((name) => name !== 'Err');

/** The errors that an arm names, or null when it asks for more. */
function typesOf(code: Code, arm: number): string[] | null {
  const { statements } = code;
  const { text } = statements[arm];
  // Elixir: `rescue` with `ShapeError -> …` below it.
  const below = /^rescue$/.test(text)
    ? childrenOf(statements, arm).map((n) => statements[n].text.split('->')[0])
    : [];
  if (/\bwhen\b(?!.*(?:attempt|tries))/i.test(text)) return null;
  return errorsIn([text, ...below].join());
}
/** The arm catches what the check raises. */
function hears(code: Code, arm: number, error: string): boolean {
  const types = typesOf(code, arm);
  const raised = errorsIn(error);
  if (!types || types.length === 0) return !!types;
  return types.some((t) =>
    raised.length > 0 ? ALL.test(t) || raised.includes(t) : OF_ANSWER.test(t)
  );
}
const isNetwork = (types: readonly string[] | null) =>
  !!types?.length && types.every((t) => OF_NETWORK.test(t));

/** No test stands between the head of the loop and statement `n`. */
const isStraight = ({ statements }: Code, scope: number, n: number) =>
  around(statements, n).every((p) => {
    const { text } = statements[p];
    return p <= scope || PLAIN.test(text);
  });
/** What is sent is the same in every round of `scope`, or the same with more
 * behind it. */
function isSame({ code, fn, at, args }: Asked, scope: number): boolean {
  const { statements, syntax } = code;
  const isPlainText = (text: string) =>
    callsIn(text, code).every((c) => isWrap(c, code, text));
  if (!isPlainText(args)) return false;
  const own = pathsIn(args).map(rootOf);
  const isOwn = (x: string) =>
    own.includes(x) || !!fn?.params.some((p) => p.name === x);
  const names = new Set(own);
  const isSent = (x: string | undefined) => names.has(rootOf(x ?? ''));
  for (let size = -1; size !== names.size;) {
    size = names.size;
    for (let n = scope + 1; n <= statements[scope].last; n++) {
      const { text } = statements[n];
      const set = assignmentIn(text);
      const right = set
        ? set.names.some(isSent) && set.right
        : callsIn(text, code).find((c) => isSent(pathsIn(c.path)[0]))?.args;
      if (n === at || !right) continue;
      const isOther =
        (n > at || !isStraight(code, scope, n)) &&
        set &&
        !set.adds &&
        set.names.some((x) => isOwn(x)) &&
        !pathsIn(right).some(isSent);
      if (!isPlainText(right) || isOther) return false;
      for (const x of pathsIn(right)) names.add(rootOf(x));
    }
  }
  const { text } = statements[scope];
  const byLoop = assignmentIn(text)?.names ?? [];
  return ![...byLoop, ...boundIn(text, syntax)].some(isSent);
}

/** Whether a wrong answer that shows at `show` gets a new round of `scope`. */
function goesRound(code: Code, scope: number, show: Show): boolean {
  const { statements } = code;
  const { i, does, error, branch } = show;
  /** The way on from `n` leaves the loop. */
  const isOut = (n: number) => {
    const blocks = around(statements, n);
    return statements
      .slice(statements[n].last + 1, statements[scope].last + 1)
      .some((s) => LEAVES.test(s.text) && blocks.includes(s.parent));
  };
  if (!holds(statements, scope, i)) return false;
  if (does === 'bad') return branch.some((s) => NEXT.test(s));
  if (does === 'good')
    return branch.some((s) => /^(?:return|break)\b/.test(s)) && !isOut(i);
  const arm = armsOf(code, i, scope).find(
    (a) => a > scope && hears(code, a, error)
  );
  if (arm === undefined) return false;
  // `catch (JsonException e) { throw new ShapeError(e); }`
  const next = childrenOf(statements, arm).find(
    (n) =>
      /^(?:raise|throw)\b/.test(statements[n].text) &&
      errorsIn(statements[n].text).length > 0
  );
  if (next !== undefined) {
    const { text } = statements[next];
    return goesRound(code, scope, { ...show, i: next, error: text });
  }
  // `if attempt == 0: raise`: the first error leaves.
  const isAtOnce = childrenOf(statements, arm).some((n) => {
    const c = conditionOf(code, n);
    return (
      !!c?.branch.some((s) => LEAVES.test(s)) &&
      !/(?:==|>=?)\s*[1-9]/.test(withNumbers(c.test, code))
    );
  });
  if (isAtOnce) return false;
  const again = bodyOf(code, arm);
  if (again.some((s) => NEXT.test(s))) return true;
  return !again.some((s) => LEAVES.test(s)) && !isOut(arm);
}
const NEXT = /^(?:continue|next)\b/;
/** A right answer leaves the loop. */
function getsOut({ statements }: Code, scope: number, { i, does }: Show) {
  return (
    does === 'good' ||
    statements
      .slice(i, statements[scope].last + 1)
      .some(({ text }) => /^(?:return|break)\b/.test(text))
  );
}

/** A bare `retry` may be anybody's. The head of the file says whose. */
const MAX_HEAD = 5_000;
const IMPORTS =
  /^(?:from|import|use) (?:\w+, ){0,9}(?:tenacity|backoff|com\.github\.michaelbull|Illuminate|OpenAI\\Laravel)\b|package:retry\/|\/retry-go\b/m;
/** Options that ask for more than the type of the error, or turn it around. */
const PICKS =
  /result|!|\bname\s*=|not_|exclude|ignore|abort|no_?retry|predicate|condition|give_?up|_?if(?!_exception_type|: \(e\) => e is \w+$)|\bretry\s*=(?!\s*(?:\w+\.)?retry_if)/i;
/** An option with the errors to ask again for. */
const NAMES_ERRORS = /\bon\w*\s*[:=]|retry_?(?:on|for|if)|include/i;
/** `stop_after_attempt(1)`, `retry(0)`, `tries: 1` */
const ONCE = /(?:attempt|tr(?:y|ies)|times)\w*\s*[=:(]+\s*[01](?![\w.])/i;
/** Which errors a retry library in statement `i` asks again for. */
function library(code: Code, i: number, shows: readonly Show[]) {
  const { text } = code.statements[i];
  const m = LIBRARY.exec(text);
  if (!m) return null;
  // A function of this file or of another one with the name of a library.
  const isKnown =
    /[A-Z]|::/.test(m[0]) ||
    IMPORTS.test(code.lexed.uncommented.slice(0, MAX_HEAD));
  if (!isKnown || code.named.has(m[0].split(/\W/).at(-1)!)) return 'maybe';
  const rest = text.slice(m.index + m[0].length).trimStart();
  const args = rest.slice(0, closing(rest, 0));
  const types = errorsIn(args).filter((t) => /Err|Exc|Time_?[oO]ut/.test(t));
  const raised = shows.flatMap((s) => errorsIn(s.error));
  const isRaised = types.some((t) => raised.includes(t));
  if (isNetwork(types) && !isRaised) return 'network';
  const isAll =
    (types.length === 0 && !NAMES_ERRORS.test(args)) ||
    isRaised ||
    types.some((t) => OF_ANSWER.test(t));
  const isMore =
    !PICKS.test(args) && !ONCE.test(withNumbers(m[0] + rest, code));
  return isAll && isMore ? 'all' : 'maybe';
}

const flat = (text: string) => text.replace(/\s+/g, '');

/** The statement that asks again for a wrong answer, or null without proof. */
export function askedAgain(q: Asked): number | null {
  const { code, fn, at, name, args, shows } = q;
  const { statements } = code;
  const start = fn?.index ?? -1;
  const outer = around(statements, at).filter((o) => o >= start);
  const loop = outer.find((o) => isCounted(code, o));
  if (
    loop !== undefined &&
    isSame(q, loop) &&
    shows.some((s) => goesRound(code, loop, s) && getsOut(code, loop, s))
  )
    return loop;
  const raising = shows.filter((s) => s.does === 'raises');
  const asksSame = (text: string) =>
    q.isWhole &&
    callsIn(text, code).some((c) => {
      const [was, is] = [flat(args), flat(c.args)];
      return (
        c.name === name &&
        (is === was || is.startsWith(`${was}+`)) &&
        !isKept(text.slice(0, c.from), code.syntax)
      );
    });
  for (const { i, error } of raising)
    for (const arm of armsOf(code, i, start)) {
      if (!hears(code, arm, error)) continue;
      const again = bodyOf(code, arm);
      const isTold = again.some((b) =>
        /^retry\s+if\b.*[<>]=?\s*(?:[2-9]|10)\b/.test(withNumbers(b, code))
      );
      if (isTold && isSame(q, statements[arm].parent)) return arm;
      if (again.some(asksSame)) return arm;
    }
  // Go: `a, err := once(q)`, then `if err != nil { a, err = once(q) }`
  const next = statements[at].last + 1;
  const c = statements[next] && conditionOf(code, next);
  const is = /^(?:err\s*!=\s*nil|errors\.Is\(\s*err\s*,\s*(\w+)\s*\))$/.exec(
    c?.test ?? ''
  );
  const isRaised = is && raising.some((s) => !is[1] || s.error.includes(is[1]));
  if (isRaised && c!.branch.some(asksSame)) return next;
  const isFree =
    raising.length > 0 &&
    raising.every((s) => armsOf(code, s.i, start).length === 0);
  // The marks above the function: `@retry`.
  const top = topOf(statements, start);
  const marks = Array.from({ length: start - top }, (_, n) => top + n);
  const by = [...outer, ...marks].find(
    (h) => library(code, h, raising) === 'all'
  );
  return isFree && by !== undefined ? by : null;
}

const WORDS =
  /retr(?:y|ies)|attempt|back_?off|\bagain\b|resilien|polly|failsafe|polic(?:y|ies)|pipeline|\btries\b|\bredo\b/i;
/** An option of the client, which asks again for errors of the network. */
const OF_CLIENT =
  /(?<!\w)\w*(?:max|with|num)_?(?:max)?_?retries\w*\s*(?:[=:]\s*\w+)?/gi;
const ROUND = /^(?:while|repeat|loop)\b|^for\b[^:]*;|\.times\b/;

/** Something around the call looks as if it asks again. */
export function looksRetried(q: Asked): boolean {
  const { code, fn, at, name, args, shows } = q;
  const { statements } = code;
  const start = fn?.index ?? -1;
  const end = fn ? statements[start].last : statements.length - 1;
  const arms = armsOf(code, at, start);
  // A pasted loop before the call that nobody has moved the call into.
  const isUnwritten = /\bnot written yet\b/i.test(
    code.lexed.uncommented.slice(statements[start]?.at ?? 0, statements[at].at)
  );
  // Only a lost connection is tried again.
  const isOfNetwork =
    arms.length > 0 && arms.every((a) => isNetwork(typesOf(code, a)));
  for (let n = topOf(statements, Math.max(0, start)); n <= end; n++) {
    const { text, parent, last } = statements[n];
    if (isUnwritten && last < at) continue;
    const by = library(code, n, shows);
    if (
      by
        ? by !== 'network'
        : !isOfNetwork && WORDS.test(text.replace(OF_CLIENT, ''))
    )
      return true;
    if (n === at || n === start || isOfNetwork) continue;
    const isSecond = callsIn(text, code).some((c) => {
      const isMore = args !== '' && flat(c.args).startsWith(flat(args));
      if (c.name === fn?.name) return true;
      return c.name === name
        ? isMore || parent !== statements[at].parent
        : isMore && arms.includes(parent);
    });
    if (isSecond) return true;
  }
  return [at, ...around(statements, at)].some((p) => {
    const { text } = statements[p];
    if (p < start) return false;
    if (p === at) return handsOn(code, p);
    const isRound = isCounted(code, p) || ROUND.test(text);
    return isRound || /^for/.test(text)
      ? (isRound && !isOfNetwork) || shows.some((s) => goesRound(code, p, s))
      : !runsInPlace(code, p);
  });
}
