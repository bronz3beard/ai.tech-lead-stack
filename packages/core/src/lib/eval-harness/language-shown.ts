/**
 * Whether an eval only shows the answers of the model, in the languages that
 * are not parsed. The answers are followed from where the eval asks for them,
 * through its names. A use that neither shows them nor hands them
 * on may judge them: a comparison, a scorer, a file for another step. Read with
 * text patterns. Pure.
 */
import { ANSWER } from './language-answer';
import {
  assignmentIn,
  type Call,
  callsIn,
  pathsIn,
  rootOf,
} from './language-expressions';
import type { Unit } from './language-links';
import { type Code, codeOf, split } from './language-statements';

/** Where an eval asks for something of the product that leads to the call. */
export interface Asked {
  file: string;
  at: number;
  name: string;
}
/** More of them no person wrote. */
const MAX_SIZE = 200_000;
const MAX_TEXT = 5_000;
const MAX_ROUNDS = 20;
const MAX_CALLS = 20;

/** They show what they are given. */
const SHOWS =
  /^(?:(?:System\.(?:out|err)|Console(?:\.(?:Out|Error))?|\$?std(?:out|err)|STD(?:OUT|ERR)|fmt|io|IO|Kernel|\w*[lL]og(?:ger|s|ging)?|LOG(?:GER)?|os\.Std(?:out|err)|slog|Debug|Trace|tb?|this|self)\.)*(?:e?[pP]rint\w*!?|[pP]uts|pp?|Write(?:Line|String)?(?:Async)?|write(?:ln)?|echo|inspect|[iI]nfo\w*!?|[dD]ebug\w*!?|[wW]arn\w*!?|[tT]race\w*!?|(?<=[lL]og\w*\.)[eE]rror\w*|dbg!|[lL]og[f!]?|var_dump|var_export|print_r|dump|dd|NSLog)$/;
/** The same without brackets, in Ruby and PHP. */
const SHOWS_NEXT =
  /(?:^|[\s;{|>])(?:(?:\$?std(?:out|err)|STD(?:OUT|ERR))\.)?(?:puts|pp?|print|warn|echo)\s[^;]*_answer/i;
/** They judge what they are given, by the words in their names. */
const JUDGES =
  /assert|expect|require|ensure|should|must|scor|grad(?:e|ing)|judg|\brat(?:e|ing)|eval|check|verif|valid|match|pass|correct|accura|similar|distance|contain|includ|equal|xct|(?<![a-z])(?:is|has)(?=[A-Z_])|\?$/i;
/** They give the same in another form, or go through it. */
const KEEPS =
  /^(?:\w*(?:format|sprint|json|encode|marshal|seriali[sz]e|generate|dump|map|join|replace|gsub|split|substr|slice|trim|strip|upper|lower|chomp|squish)\w*|get\w*|fetch|at|nth|take|drop|limit|first|last|truncate|ellipsis|wordwrap|str_?pad|(?:pad|l|r)\w*just|collect\w*|select|reduce|fold\w*|zip|sort\w*|to\w+|of|\w+Of|Pair|Ok|Some|array_\w+|async|spawn|copyOf\w*|plus|concat)[?!]?$/i;
/** They stop on an answer that is not there. */
const UNWRAPS =
  /^(?:unwrap\w*|expect|context|with_context|map_err|ok_or\w*|orElse\w*|or_else)$/;
const IS_LAMBDA = /[=-]>|\bfunc(?:tion)?\b|\bfn\b|\|/;
/** An answer beside a sign that compares. */
const COMPARES =
  /_answer(?:[\w.?!]|\([^()]*\)|\[[^[\]]*\])*[\s)]*(?:[!=]==?|=~|!~|[<>]=?\s)|(?:[!=]==?|=~|!~|\s[<>]=?|\bin)[\s(]*_answer/;
/** `answer.isEmpty` */
const LOOKS_AT = /_answer(?:\.\w+)*\.(?:is|has)[A-Z_]\w*/;
const STOPS = /\b(?:throw|raise|panic|die|abort)\b/;
const TAKES_APART =
  /^(?:let\b[^=]*=\s*|return\s+)?(?:case|match|switch|when)\b/;
/** Nothing is done with it, or it is only made: `String answer;` */
const IS_ALONE =
  /^(?:(?:await|try[?!]?|_\s*=|new|\()\s*)*_answer(?:[\w.?!;)\],]|\s*\{\})*$/;
const IS_MADE =
  /^(?!return\b)(?:[\w<>[\],.?]+\s+)+_answer\s*(?:[:\s][^=(]*)?;?$/;
/** A block or a function gives what stands last in it. */
const GIVES_LAST = /^(?:ruby|elixir|rust|kotlin|swift)$/;
/** Words of a text, not only the signs between two parts. */
const SAYS = /(["'`])\s{3,}\1/;

const bare = (name: string) => name.replace(/[?!]$/, '');
const hasAnswer = (text: string) => /\b_answer\b/.test(text);
/** `answers` of `this.answers.all`. */
const lastRoot = (name: string) => rootOf(name.replace(/^(?:this|self)\./, ''));

/** A word before a bracket that belongs to no call: `return (new A()).ask(q)`. */
const WORD =
  /^(?:return|yield|echo|print|puts|pp?|if|elsif|unless|while|until|and|or|not|in|case|when|assert|await)\s+(?=\()/;
/** A text with something else in the place of a call. */
function put(text: string, { from, close }: Call, by: string): string {
  const word = WORD.exec(text.slice(from, close))?.[0] ?? '';
  return text.slice(0, from) + word + by + text.slice(close + 1);
}

/** One file of the eval, with what is known of its names so far. */
interface Own {
  code: Code;
  /** The statements that ask, with the names they ask. */
  asks: Map<number, Set<string>>;
  /** Names that hold an answer. */
  held: Set<string>;
}

/** The innermost statement around a place. */
function statementAt({ statements }: Code, at: number): number {
  let low = 0;
  for (let high = statements.length; low < high;) {
    const middle = (low + high) >> 1;
    if (statements[middle].at > at) high = middle;
    else low = middle + 1;
  }
  let i = low - 1;
  while (i >= 0 && statements[i].end <= at) i = statements[i].parent;
  return i;
}

export function onlyShows({
  units,
  asked,
}: {
  /** The eval, then what stands beside it. */
  units: readonly Unit[];
  asked: readonly Asked[];
}): boolean {
  if (asked.length === 0) return false;
  const files = units.flatMap(({ file, lexed }): Own[] => {
    const code = codeOf({ file, text: lexed.uncommented, lexed });
    if (!code) return [];
    const asks: Own['asks'] = new Map();
    for (const a of asked)
      if (a.file === file) {
        const i = statementAt(code, a.at);
        asks.set(i, (asks.get(i) ?? new Set()).add(a.name));
      }
    return [{ code, asks, held: new Set() }];
  });
  // Nobody can tell what is done in one that is too large to be read.
  const size = files.reduce((sum, f) => sum + f.code.text.length, 0);
  const isRead = files.every((f) =>
    f.code.statements.every((s) => s.text.length <= MAX_TEXT)
  );
  if (size > MAX_SIZE || !isRead) return true;
  const isOwn = (name: string) => files.some((f) => f.code.named.has(name));
  let isChanged = true;
  const add = <T>(set: Set<T>, item: T) => {
    isChanged ||= !set.has(item);
    set.add(item);
  };

  /** The text of a statement, with `_answer` for each answer in it. */
  const marked = ({ code, asks, held }: Own, i: number) => {
    const { statements, syntax } = code;
    // `let` is no name of a call elsewhere.
    let text = statements[i].text.replace(/\.let(?=\s*\()/g, '.also');
    const own = [...(asks.get(i) ?? [])];
    const calls = new Set([...own, ...held]);
    for (let n = 0; n < MAX_CALLS && calls.size > 0; n++) {
      const call = callsIn(text).find((c) => calls.has(bare(c.name)));
      if (!call) break;
      text = put(text, call, ANSWER);
    }
    // `replier.reply "q"`, `&Shop.Ask.ask/1`, `cities.map(ask)`
    const rest = /ruby|elixir/.test(syntax)
      ? '(?:\\/\\d|[ \\t]+["\'\\w:@][^)\\]}]*)?'
      : '';
    if (own.length > 0)
      text = text.replace(
        new RegExp(
          `(?:[@$\\w]|\\([^()]*\\)|[?!]?\\s?(?:\\.|::)\\s?){0,99}(?<!\\w)(?:${own.join('|')})\\b[?!]?(?!\\s*[:=(])${rest}`,
          'g'
        ),
        ANSWER
      );
    const names = [...held];
    if (names.length > 0)
      text = text.replace(
        new RegExp(
          `(?<![\\w.])(?:(?:\\$?this|self)\\s?\\??\\.\\s?|[@$]{1,2})?(?:${names.join('|')})(?!\\w|\\s*:(?!:)|\\s*=(?![=~>]))`,
          'g'
        ),
        ANSWER
      );
    return text;
  };

  /** What a call that gets an answer does with it: `judges` when it may judge
   * it, `keeps` when it gives it back in some form, `ends` when it shows it;
   * null without an answer. */
  const useOf = (text: string, c: Call) => {
    const before = text.slice(0, c.from);
    const to = text.slice(c.from, c.close - c.args.length);
    const isPiped = /_answer\s*\|>\s*$/.test(before.slice(-99));
    const isOn = isPiped || hasAnswer(to);
    if (!isOn && !hasAnswer(c.args)) return null;
    if (COMPARES.test(c.args)) return 'judges';
    const args = split(c.args);
    // `fmt.Fprintln(file, answer)`
    if (SHOWS.test(c.path))
      return /^[Ff](?:print|write)/.test(c.name) && !/std/i.test(args[0])
        ? 'judges'
        : 'ends';
    if (isOwn(bare(c.name))) return 'judges';
    if (IS_LAMBDA.test(c.args)) return 'judges';
    if (isOn && UNWRAPS.test(c.name)) return 'keeps';
    if (
      KEEPS.test(c.name) ||
      (/\bnew\s+$/.test(before.slice(-99)) && !to.includes(')'))
    )
      return 'keeps';
    const isJudged =
      JUDGES.test(c.path) ||
      SAYS.test(c.args) ||
      args.filter(hasAnswer).length > 1 ||
      args.some((arg) => !hasAnswer(arg) && pathsIn(arg).length > 0) ||
      // `save(answer);`
      (!isOn && /^\s*(?:(?:await|try[?!]?)\s+)*$/.test(before));
    return isJudged ? 'judges' : 'keeps';
  };
  /** The statement with `_answer` for all that is made of an answer, and
   * without what is done with it; null when a call in it may judge it. */
  const reduced = (source: string): string | null => {
    let text = source;
    for (let n = 0; n < MAX_CALLS; n++) {
      const before = text;
      for (const call of callsIn(text)) {
        const use = useOf(text, call);
        if (use === 'judges') return null;
        if (!use) continue;
        text = put(text, call, use === 'ends' ? '_own' : ANSWER);
        break;
      }
      if (text.includes('|>'))
        text = text
          .replace(/[^|;=]{0,300}\|>\s*_answer\b/g, ANSWER)
          .replace(/_answer\s*\|>\s*_own/g, '_own');
      if (text === before) break;
    }
    return text;
  };

  /** Statement `i` stands last in its block. */
  const isLast = ({ statements, text }: Code, i: number) => {
    const { parent, end, last } = statements[i];
    const next = statements[last + 1];
    return next?.parent !== parent || text.slice(end, next.at).includes('}');
  };
  /** Whether statement `i` may judge the answers in it. */
  const mayJudge = (own: Own, i: number, source: string): boolean => {
    const { code } = own;
    const { statements, syntax, heads } = code;
    if (!hasAnswer(source)) return false;
    const rest = reduced(source);
    if (rest === null) return true;
    const text = rest
      .replace(/\berr\w*\s*[!=]=\s*nil|\bnil\s*[!=]=\s*err\w*/g, '')
      .replace(/_answer(?:[\w.?!]|\(\))*\s*[!=]==?\s*(?:null|nil)\b/g, 'null')
      .trim();
    if (!hasAnswer(text)) return false;
    const isLoop = /^for(?:each)?\b/.test(text);
    if (
      (!isLoop && COMPARES.test(text)) ||
      LOOKS_AT.test(text) ||
      STOPS.test(text) ||
      (/^(?:ruby|elixir)$/.test(syntax) && /_answer(?:\.\w+)*\?/.test(text))
    )
      return true;
    if (SHOWS_NEXT.test(text)) return false;
    const { text: written } = statements[i];
    if (
      TAKES_APART.test(text) ||
      /^(?:else\s+)?(?:if|unless|elsif|while|until|guard)\b/.test(text)
    )
      return true;
    if (heads.has(i)) return true;
    if (hasAnswer(assignmentIn(text)?.right ?? '')) {
      for (const name of assignmentIn(written)?.names ?? [])
        if (!(syntax === 'go' && /^(?:err|_$)/.test(name)))
          add(own.held, lastRoot(name));
      return false;
    }
    if (isLoop || !IS_ALONE.test(text))
      return syntax === 'ruby' || !IS_MADE.test(text);
    // What stands last in a block may be given back.
    return (
      statements[i].parent >= 0 && GIVES_LAST.test(syntax) && isLast(code, i)
    );
  };

  for (let round = 0; isChanged; round++) {
    if (round > MAX_ROUNDS) return true;
    isChanged = false;
    for (const own of files)
      for (const i of own.code.statements.keys()) {
        const text = marked(own, i);
        // It asks in a way that is not read.
        if (own.asks.has(i) && !hasAnswer(text)) return false;
        if (mayJudge(own, i, text)) return false;
      }
  }
  return true;
}
