/**
 * Whether an eval only shows the answers of the model, in the languages that
 * are not parsed. The answers are followed from where the eval asks for them,
 * through its names. A use that neither shows them nor hands them
 * on may judge them: a comparison, a scorer, a file for another step. Read with
 * text patterns. Pure.
 */
import { ANSWER } from './language-answer';
import { type Call, callsIn } from './language-expressions';
import type { Unit } from './language-links';
import { type Code, codeOf } from './language-statements';

/** Where an eval asks for something of the product that leads to the call. */
export interface Asked {
  file: string;
  at: number;
  name: string;
}
/** More of them no person wrote. */
const MAX_SIZE = 200_000;
const MAX_TEXT = 5_000;
const MAX_CALLS = 20;

/** They show what they are given. */
const SHOWS =
  /^(?:(?:System\.(?:out|err)|Console(?:\.(?:Out|Error))?|\$?std(?:out|err)|STD(?:OUT|ERR)|fmt|io|IO|Kernel|\w*[lL]og(?:ger|s|ging)?|LOG(?:GER)?|os\.Std(?:out|err)|slog|Debug|Trace|tb?|this|self)\.)*(?:e?[pP]rint\w*!?|[pP]uts|pp?|Write(?:Line|String)?(?:Async)?|write(?:ln)?|echo|inspect|[iI]nfo\w*!?|[dD]ebug\w*!?|[wW]arn\w*!?|[tT]race\w*!?|(?<=[lL]og\w*\.)[eE]rror\w*|dbg!|[lL]og[f!]?|var_dump|var_export|print_r|dump|dd|NSLog)$/;
/** Nothing is done with it. */
const IS_ALONE =
  /^(?:(?:await|try[?!]?|_\s*=|new|\()\s*)*_answer(?:[\w.?!;)\],]|\s*\{\})*$/;
/** A block or a function gives what stands last in it. */
const GIVES_LAST = /^(?:ruby|elixir|rust|kotlin|swift)$/;

const bare = (name: string) => name.replace(/[?!]$/, '');
const hasAnswer = (text: string) => /\b_answer\b/.test(text);

/** A word before a bracket that belongs to no call: `return (new A()).ask(q)`. */
const WORD =
  /^(?:return|yield|echo|print|puts|pp?|if|elsif|unless|while|until|and|or|not|in|case|when|assert|await)\s+(?=\()/;
/** A text with something else in the place of a call. */
function put(text: string, { from, close }: Call, by: string): string {
  const word = WORD.exec(text.slice(from, close))?.[0] ?? '';
  return text.slice(0, from) + word + by + text.slice(close + 1);
}

/** One file of the eval. */
interface Own {
  code: Code;
  /** The statements that ask, with the names they ask. */
  asks: Map<number, Set<string>>;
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
    return [{ code, asks }];
  });
  // Nobody can tell what is done in one that is too large to be read.
  const size = files.reduce((sum, f) => sum + f.code.text.length, 0);
  const isRead = files.every((f) =>
    f.code.statements.every((s) => s.text.length <= MAX_TEXT)
  );
  if (size > MAX_SIZE || !isRead) return true;
  const isOwn = (name: string) => files.some((f) => f.code.named.has(name));

  /** The text of a statement, with `_answer` for each answer in it. */
  const marked = ({ code, asks }: Own, i: number) => {
    let { text } = code.statements[i];
    const names = asks.get(i);
    for (let n = 0; names && n < MAX_CALLS; n++) {
      const call = callsIn(text).find((c) => names.has(bare(c.name)));
      if (!call) break;
      text = put(text, call, ANSWER);
    }
    return text;
  };
  /** The statement without the calls that show an answer; null when another
   * call gets it: that one may judge it. */
  const reduced = (source: string): string | null => {
    let text = source;
    for (let n = 0; n < MAX_CALLS; n++) {
      const call = callsIn(text).find((c) =>
        hasAnswer(text.slice(c.from, c.close))
      );
      if (!call) break;
      const isFile = /^[Ff](?:print|write)/.test(call.name);
      if (!SHOWS.test(call.path) || (isFile && !/^[^,]*std/i.test(call.args)))
        return null;
      text = put(text, call, '_own');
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
  const mayJudge = ({ code }: Own, i: number, source: string): boolean => {
    const text = reduced(source)?.trim();
    if (text === undefined) return true;
    if (!hasAnswer(text)) return false;
    // What stands last in a block may be given back.
    return (
      !IS_ALONE.test(text) ||
      (code.statements[i].parent >= 0 &&
        GIVES_LAST.test(code.syntax) &&
        isLast(code, i))
    );
  };

  for (const own of files)
    for (const i of own.asks.keys()) {
      const text = marked(own, i);
      // It asks in a way that is not read.
      if (!hasAnswer(text) || mayJudge(own, i, text)) return false;
    }
  return true;
}
