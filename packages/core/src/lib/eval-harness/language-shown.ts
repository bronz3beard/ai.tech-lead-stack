/**
 * Whether an eval only shows the answers of the model, in the languages that
 * are not parsed. The answers are followed from where the eval asks for them,
 * through its names and functions. A use that neither shows them nor hands them
 * on may judge them: a comparison, a scorer, a file for another step. Read with
 * text patterns. Pure.
 */
import { ANSWER } from './language-answer';
import {
  assignmentIn,
  boundIn,
  type Call,
  callsIn,
  pathsIn,
  rootOf,
} from './language-expressions';
import type { Unit } from './language-links';
import { TYPES } from './language-near';
import {
  type Code,
  closing,
  codeIn,
  split,
  type Statement,
} from './language-statements';
import { withBlocks } from './ruby-blocks';

/** Where an eval asks for something of the product that leads to the call. */
export interface Asked {
  file: string;
  at: number;
  name: string;
}
/** More of them no person wrote: signs of an eval with all that it uses, and of
 * one statement without the cases that it lists. */
const MAX_SIZE = 1_000_000;
const MAX_TEXT = 5_000;
/** `{"Capital of France?", "Paris"}` */
const IN_BRACKETS = /[([{][^()[\]{}]+[)\]}]/g;
const MAX_ROUNDS = 20;
const MAX_CALLS = 20;
const MAX_NESTED = 20;

/** They show what they are given. */
const SHOWS =
  /^(?:(?:System\.(?:out|err)|Console(?:\.(?:Out|Error))?|\$?std(?:out|err)|STD(?:OUT|ERR)|fmt|io|IO|Kernel|\w*[lL]og(?:ger|s|ging)?|LOG(?:GER)?|os\.Std(?:out|err)|slog|Debug|Trace|tb?|this|self)\.)*(?:e?[pP]rint\w*!?|[pP]uts|pp?|Write(?:Line|String)?(?:Async)?|write(?:ln)?|echo|inspect|[iI]nfo\w*!?|[dD]ebug\w*!?|[wW]arn\w*!?|[tT]race\w*!?|(?<=[lL]og\w*\.)[eE]rror\w*|dbg!|[lL]og[f!]?|var_dump|var_export|print_r|dump|dd|NSLog)$/;
/** The same in a command of Laravel or Symfony: `$this->table(…)`. */
const SHOWS_IN_COMMAND = /^\$(?:this|output|io)\.(?:line|table|text|writeln)$/;
/** The same without brackets, in Ruby and PHP. */
const SHOWS_NEXT =
  /(?:^|[\s;{|>])(?:(?:\$?std(?:out|err)|STD(?:OUT|ERR))\.)?(?:puts|pp?|print|warn|echo)\s[^;]*_answer/i;
/** They judge what they are given, by the words in their names. */
const JUDGES =
  /assert|expect|require|ensure|should|must|scor|grad(?:e|ing)|judg|\brat(?:e|ing)|eval|check|verif|valid|match|pass|correct|accura|similar|distance|contain|includ|equal|xct|(?<![a-z])(?:is|has)(?=[A-Z_])|\?$/i;
/** The same in a file whose statements are not read: Scala. */
const MAY_JUDGE = /\b(?:assert|should|must|expect|check|scor|grad)|[!=]=/i;
/** Something that only wants an error: `assertThrows(…, () -> ask(q))`. */
const WANTS_ERROR =
  /assert_?(?:Throws\w*|Fails(?:With)?|raises?)\b|\b(?:shouldThrow\w*|\w*ThrownBy|raise_error|throwsA|throws:|is_err\(|(?:unwrap|expect)_err|(?<!@)Throws\w*(?=[<(]))/i;
/** They give the same in another form, or go through it. */
const KEEPS =
  /^(?:\w*(?:format|sprint|json|encode|marshal|seriali[sz]e|generate|dump|map|join|replace|gsub|split|substr|slice|trim|strip|upper|lower|chomp|squish)\w*|get\w*|fetch|at|nth|take|drop|limit|first|last|truncate|ellipsis|wordwrap|str_?pad|(?:pad|l|r)\w*just|collect\w*|select|reduce|fold\w*|zip|sort\w*|to\w+|of|\w+Of|Pair|Ok|Some|array_\w+|async|spawn|copyOf\w*|plus|concat)[?!]?$/i;
/** They stop on an answer that is not there. */
const UNWRAPS =
  /^(?:unwrap\w*|expect|context|with_context|map_err|ok_or\w*|orElse\w*|or_else)$/;
const ADDS =
  /^(?:add|push|append|put|set|insert|store|array_push|TryAdd|Enqueue)(?:All|_?back|Last)?!?$/i;
/** What is written into: the screen, or a text that is still to be used. */
const WRITER =
  /std_?(?:out|err)|\bSystem\.(?:out|err)\b|\bConsole\.(?:Out|Error)\b|\bString(?:Builder|Buffer|IO|(?:::|\.)new)\b|\bbytes\.Buffer|\bstrings\.Builder/i;
const EACH = /^(?:each\w*|for_?each\w*)$/i;
/** The parameters of a function without a name. */
const LAMBDA =
  /(\w+|\([^()]*\))\s*(?:async\s*)?(?:->|=>)|\|([^|]*)\||\bfn\b([^>]*)->|\bfunc(?:tion)?\s*\(([^()]*)\)|^\s*\(?([\w\s,]+)\)?\s+in\b/g;
/** What their block gives is dropped. */
const DROPS =
  /^(?:(?:await|return|try)\s+)*(?:\[[^[\]]*\]\s*\.\s*)?(?:[\w$]+(?:\([^()]*\))?\s*(?:\.|::)\s*)*(?:each\w*|for_?each\w*|test\w*|it|describe|context|scenario|specify|example|group|runBlocking|runTest|launch|Task|spawn|thread|times|step|block_on)\b/i;
const CONTROL =
  /^(?:\W*(?:else|if|unless|for|foreach|while|until|loop|switch|match|case|when|try|do|catch|rescue|finally|ensure|begin|with|using|defer|go|guard|lock|synchronized|let\b[^=]*=\s*(?:match|if))\b|\W*$)/;
/** A print calls these for an object: `func (r Result) String() string`. */
const IS_TEXT_OF = /^_*(?:to_?s(?:tring)?|String|inspect|description)$/i;
/** Nobody calls these. */
const STARTS = /\bmain\b|test|\bFact\b|\bTheory\b/i;
const IS_LAMBDA = /[=-]>|\bfunc(?:tion)?\b|\bfn\b|\|/;
/** An answer beside a sign that compares. */
const COMPARES =
  /_answer(?:[\w.?!]|\([^()]*\)|\[[^[\]]*\])*[\s)]*(?:[!=]==?|=~|!~|[<>]=?\s)|(?:[!=]==?|=~|!~|\s[<>]=?|\bin)[\s(]*_answer/;
/** A list, a map or an object that holds an answer. */
const LITERAL =
  /(?:(?:\bnew\s+)?[\w.<>&*[\]]{0,99}\s?%?\{|(?<![\w)\]>])\[|(?<![\w)\]>?!]\s?)\()([^(){}[\]]*_answer[^(){}[\]]*)[)}\]]/g;
const ASKS = new RegExp(`${COMPARES.source}|&&|\\|`);
/** `answer.isEmpty` */
const LOOKS_AT = /_answer(?:\.\w+)*\.(?:is|has)[A-Z_]\w*/;
const TAKES_APART =
  /^(?:let\b[^=]*=\s*|return\s+)?(?:case|match|switch|when)\b|\bswitch\s*(?:\{\}|$)/;
/** A form that wants one certain answer: a written text, a number, a pinned name
 * or one value of an enum, `Label::Refund`, `.refund`, `REFUND`, `:refund`. */
const WANTS_TEXT = /["'`~]|(?<!\w)\d|\^\w/;
const VALUES =
  /(?:::|\.|(?<![\w:]):)\s?(\w+)|(?<![\w.:])(\p{Lu}\w*)(?!\w|\s*(?:\{|\.|::|\())/gu;
/** Every answer has one of these. */
const IS_PLAIN =
  /^(?:some|ok|just|value|text|success\w*|none|nil|null|nothing)$/i;
/** `Err(e)`, `.failure(let error)`: there is no answer. */
const IS_FAILURE = /[eE]rr|fail|[eE]xception/i;
const wantsOne = (form: string) =>
  !IS_FAILURE.test(form) &&
  (WANTS_TEXT.test(form) ||
    [...form.matchAll(VALUES)].some((m) => !IS_PLAIN.test(m[1] ?? m[2])));
/** What is done for one form is counted or ends the eval: not only shown. */
const ACTS =
  /\+\+|--|[-+]=|(?<![:=!<>])=(?![=>~])|\b(?:true|false|exit|record|\w*[fF]ail\w*|assert\w*|throw|panic|raise|abort)\b|(?:[-=]>|:)\s*[01]\b/;
/** `guard case .refund = answer`, `if let Label::Refund = answer`,
 * `assert {:ok, "Paris"} = answer` */
const MUST_BE =
  /^(?:(?:else\s+)?(?:if|guard|while)\s+(?:case|let)\b|let\b(?=[\s\S]*\belse\b)|assert\b|(?=[{%[:"^]))([^=]*[^=!<>])=(?![=~>])\s*(?:(?:try[?!]?|await)\s+)*_answer/;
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
const wordsOf = (text: string): string[] => text.match(/[\p{L}_]\w*/gu) ?? [];
const lambdaIn = (text: string) =>
  [...text.matchAll(LAMBDA)].flatMap((m) =>
    wordsOf(m.slice(1).find(Boolean) ?? '')
  );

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
  /** The names in each of its statements. */
  words: string[][];
  /** The statements that ask, with the names they ask. */
  asks: Map<number, Set<string>>;
  /** Names that hold an answer. */
  held: Set<string>;
  /** Names of what is written into. */
  writers: Set<string>;
  /** Statements whose block gets an answer from them. */
  gets: Set<number>;
  /** Statements whose block gives an answer to them. */
  gives: Set<number>;
}

/** The innermost statement around a place. */
export function statementAt({ statements }: Code, at: number): number {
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
  const [own] = units;
  if (!codeIn(own)) return !MAY_JUDGE.test(own.body);
  const files = units.flatMap((unit): Own[] => {
    const { file } = unit;
    const read = codeIn(unit);
    if (!read) return [];
    const code = withBlocks(read);
    const words = code.statements.map((s) => [...new Set(wordsOf(s.text))]);
    const asks: Own['asks'] = new Map();
    for (const a of asked)
      if (a.file === file) {
        let i = statementAt(code, a.at);
        // Ruby: the blocks of one line all have its place.
        const { at } = code.statements[i] ?? {};
        while (code.statements[i - 1]?.at === at && !words[i].includes(a.name))
          i--;
        asks.set(i, (asks.get(i) ?? new Set()).add(a.name));
      }
    const [held, gets, gives] = [
      new Set<string>(),
      new Set<number>(),
      new Set<number>(),
    ];
    const writers = new Set(
      code.statements.flatMap(({ text }) =>
        WRITER.test(text)
          ? (assignmentIn(text)?.names ??
            /^var\s+(\w+)/.exec(text)?.slice(1) ??
            [])
          : []
      )
    );
    return [{ code, words, asks, held, writers, gets, gives }];
  });
  // Nobody can tell what is done in one that is too large to be read.
  const size = files.reduce((sum, f) => sum + f.code.text.length, 0);
  if (size > MAX_SIZE) return true;
  const types = new Set(
    units.flatMap(({ body }) =>
      [...body.matchAll(TYPES)].map((m) => (m[1] ?? m[2]).split('.').at(-1)!)
    )
  );
  /** The functions of the eval that give back an answer. */
  const giving = new Set<string>();
  const functionsOf = (name: string) =>
    files.flatMap((f) =>
      (f.code.named.get(name) ?? [])
        .slice(0, MAX_CALLS)
        .map((fn) => ({ f, fn }))
    );
  let isChanged = true;
  const add = <T>(set: Set<T>, item: T) => {
    isChanged ||= !set.has(item);
    set.add(item);
  };

  /** The text of a statement, with `_answer` for each answer in it. */
  const marked = ({ code, words, asks, held, gets, gives }: Own, i: number) => {
    const { statements, syntax } = code;
    // `let` is no name of a call elsewhere.
    let text = statements[i].text
      .replace(/\.let(?=\s*\()/g, '.also')
      // Ruby: what a block gets.
      .replace(/^\|[^|]*\|\s*/, '');
    const head = code.heads.get(i);
    if (head) {
      // What stands behind the parameters: `= asker.ask(q)`.
      const from = text.indexOf(head.name) + head.name.length;
      const open = /^\s*(?:<[^()]*>\s*)?\(/.exec(text.slice(from));
      text = text.slice(
        open ? closing(text, from + open[0].length - 1) + 1 : from
      );
    }
    // Those that stand in it: an eval may have thousands of names.
    const own = words[i].filter((w) => asks.get(i)?.has(w) || giving.has(w));
    const names = words[i].filter((w) => held.has(w));
    // Without the cases of a long list, but not without `{}` for a block.
    for (let n = 0; n < 3 && text.length > MAX_TEXT; n++)
      text = text.replace(IN_BRACKETS, (all) =>
        wordsOf(all).some((w) => own.includes(w) || held.has(w)) ? all : '0'
      );
    const calls = new Set([...own, ...names]);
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
    for (let p = statements[i].parent; p >= 0; p = statements[p].parent)
      if (gets.has(p)) names.push('it', '\\$0');
    if (names.length > 0)
      text = text.replace(
        new RegExp(
          `(?<![\\w.])(?:(?:\\$?this|self)\\s?\\??\\.\\s?|[@$]{1,2})?(?:${names.join('|')})(?!\\w|\\s*:(?!:)|\\s*=(?![=~>]))`,
          'g'
        ),
        ANSWER
      );
    if (!gives.has(i)) return text;
    // `answers = cases.map { … }`: what stands last in the block.
    return text.includes('{}')
      ? text.replace(/\{\}(?![\s\S]*\{\})/, `(${ANSWER})`)
      : `${text.replace(/\s*(?:\bdo\b.*|\{\s*\|.*)$/, '')}(${ANSWER})`;
  };

  /** What is given back in statement `i`: to the block it stands last in, or
   * to those that call the function. */
  const giveBack = ({ code, gives }: Own, i: number, isReturn: boolean) => {
    const { statements, heads } = code;
    let p = heads.has(i) ? i : statements[i].parent;
    // `let answer = match ask(q) { Ok(a) => a, … }`
    const goesOn = ({ text }: Statement) =>
      CONTROL.test(text) && (isReturn || !assignmentIn(text));
    while (p >= 0 && !heads.has(p) && goesOn(statements[p]))
      p = statements[p].parent;
    if (p < 0) return;
    const fn = heads.get(p);
    if (!fn) {
      if (!DROPS.test(statements[p].text)) add(gives, p);
    } else if (!STARTS.test(statements[p].text)) add(giving, bare(fn.name));
  };

  /** What a call that gets an answer does with it: `judges` when it may judge
   * it, `keeps` when it gives it back in some form, `ends` when it shows it or
   * hands it to a function that is read by itself; null without an answer. */
  const useOf = (own: Own, text: string, c: Call) => {
    const before = text.slice(0, c.from);
    const to = text.slice(c.from, c.close - c.args.length);
    const isPiped = /_answer\s*\|>\s*$/.test(before.slice(-99));
    const isOn = isPiped || hasAnswer(to);
    if (!isOn && !hasAnswer(c.args)) return null;
    if (COMPARES.test(c.args)) return 'judges';
    const args = split(c.args);
    // `fmt.Fprintln(w, answer)`, `b.WriteString(answer)`
    const isFirst = /^[Ff](?:print|write|put)/.test(c.name);
    const [writer = ''] = pathsIn(isFirst ? args[0] : to);
    const isWriter = own.writers.has(writer);
    if (isWriter) add(own.held, writer);
    // One that holds an answer already is one by its name too.
    if (isWriter || (writer === ANSWER && !isOn)) return 'ends';
    if (isFirst) return WRITER.test(writer) ? 'ends' : 'judges';
    if (SHOWS.test(c.path) || SHOWS_IN_COMMAND.test(c.path)) return 'ends';
    const functions = functionsOf(bare(c.name));
    if (functions.length > 0) {
      if (isOn && !isPiped) return 'judges';
      const given = isPiped ? [ANSWER, ...args] : args;
      for (const { f, fn } of functions)
        for (const [n, arg] of given.entries()) {
          if (!hasAnswer(arg)) continue;
          const label = /^(\w+)\s*(?::(?!:)|=(?![=>~]))/.exec(arg)?.[1];
          const param = fn.params.find((p) => p.name === label) ?? fn.params[n];
          if (param) add(f.held, param.name);
        }
      return 'ends';
    }
    if (isOn && UNWRAPS.test(c.name)) return 'keeps';
    // `json.Unmarshal([]byte(answer), &reply)`
    const filled = /&(\w+)\s*$/.exec(c.args)?.[1];
    if (filled) add(own.held, filled);
    // `answers.forEach(System.out::println)`
    const isShower = (arg: string) =>
      SHOWS.test(
        arg
          .replace(/^&|\/\d$/g, '')
          .replace(/::/g, '.')
          .replace(/^\./, '')
      );
    if (isOn && c.args.trim() !== '' && args.every(isShower)) return 'ends';
    if (ADDS.test(c.name)) {
      const list = pathsIn(/^\w+\s*\(/.test(to) ? args[0] : to)[0] ?? '';
      // `out.append(q).append(answer)`, `Map.put(answers, …)`
      if (isOn || /^\p{Lu}/u.test(list)) return 'keeps';
      if (list) add(own.held, lastRoot(list));
      return 'ends';
    }
    if (isOn)
      for (const { f, fn } of wordsOf(c.args).flatMap(functionsOf))
        for (const p of fn.params) add(f.held, p.name);
    const head = c.args.slice(0, c.args.search(IS_LAMBDA) + 1);
    if (isOn || hasAnswer(head))
      for (const name of lambdaIn(c.args)) add(own.held, name);
    if (EACH.test(c.name)) return 'ends';
    if (
      KEEPS.test(c.name) ||
      types.has(c.name) ||
      (isOn && IS_LAMBDA.test(c.args)) ||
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
  const reduced = (own: Own, source: string): string | null => {
    let text = source;
    for (let n = 0; n < MAX_CALLS; n++) {
      const before = text;
      for (const call of callsIn(text)) {
        const use = useOf(own, text, call);
        if (use === 'judges') return null;
        if (!use) continue;
        text = put(text, call, use === 'ends' ? '_own' : ANSWER);
        break;
      }
      text = text.replace(LITERAL, (all, inner) =>
        ASKS.test(inner) ? all : ANSWER
      );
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
  const blockOf = ({ statements, text }: Code, i: number) =>
    text.slice(statements[i + 1]?.at, statements[i].end);
  const isArm = ({ statements }: Code, i: number) =>
    TAKES_APART.test(statements[statements[i].parent]?.text ?? '');
  /** The head of a loop or a condition and what it runs on the same line, or
   * the way of one form. */
  const partsOf = (code: Code, i: number, text: string) => {
    const { syntax } = code;
    const head = /^(?:else\s+)?(?:if|for|foreach|while)\s*(?=\()/.exec(text);
    if (head && /^(?:java|kotlin|csharp|php|dart)$/.test(syntax)) {
      const end = closing(text, head[0].length) + 1;
      return [text.slice(0, end), text.slice(end).trim()];
    }
    if (!isArm(code, i)) return [text];
    const [form, guard = ''] = (/^(?:case|default)\b(?![^:]*[=-]>)/.test(text)
      ? /^[\s\S]*?(\bwhere\b[\s\S]*?)?:(?![\w:])\s*/
      : /^[\s\S]*?(\b(?:if|when)\b[\s\S]*?)?[=-]>\s*/
    ).exec(text) ?? [''];
    return [guard, text.slice(form.length)];
  };
  /** Takes the forms apart that an answer may have, unless they say more than
   * whether there is one: `when /Paris/`. */
  const takesApart = (own: Own, i: number): boolean => {
    const { statements, syntax } = own.code;
    const forms = statements
      .slice(i + 1, statements[i].last + 1)
      .filter((s) => s.parent === i)
      .map((s) => /^[\s\S]*?(?=[=-]>|:(?![\w:]))/.exec(s.text)?.[0] ?? '')
      .filter((form) => !IS_FAILURE.test(form));
    if (syntax === 'ruby' || forms.some((f) => WANTS_TEXT.test(f)))
      return false;
    if (forms.some(wantsOne) && ACTS.test(blockOf(own.code, i))) return false;
    for (const form of forms)
      for (const name of pathsIn(form.replace(/:\w+/g, ' ')))
        add(own.held, name);
    return true;
  };
  /** A part of a list holds an answer now: `cases.each { |c| c[:got] = … }`. */
  const holdIn = ({ code, held }: Own, i: number, name: string) => {
    const { statements, syntax } = code;
    let p = statements[i].parent;
    for (let n = 0; p >= 0 && n < MAX_NESTED; p = statements[p].parent, n++) {
      const { text } = statements[p];
      const isLoop = /^for(?:each)?\b/.test(text);
      const names = isLoop
        ? boundIn(text, syntax)
        : lambdaIn(statements[p + 1].text);
      if (!names.includes(name)) continue;
      const own = isLoop
        ? text.replace(/^.*?(?::|\bin\b)/, '')
        : (assignmentIn(text)?.right ?? text);
      const [list] = pathsIn(own);
      if (list) add(held, lastRoot(list));
    }
  };
  /** `answers.forEach { println(it) }`, `puts answers.count { |a| … }` */
  const intoBlock = ({ code, held, gets }: Own, i: number, text: string) => {
    if (!/_answer[^;]*(?:\{\}|\bdo\b|\{\s*\|)/.test(text)) return;
    add(gets, i);
    const first = code.statements[i + 1]?.text ?? '';
    for (const name of [...lambdaIn(text), ...lambdaIn(first)]) add(held, name);
  };
  /** Whether a part of statement `i` may judge the answers in it. */
  const mayJudge = (own: Own, i: number, source: string): boolean => {
    const { code } = own;
    const { statements, syntax, heads } = code;
    if (!hasAnswer(source)) return false;
    const { text: here, parent } = statements[i];
    const around = assignmentIn(here) ? '' : (statements[parent]?.text ?? '');
    if (WANTS_ERROR.test(`${here}\n${around}`)) return false;
    const rest = reduced(own, source);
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
      (/^(?:ruby|elixir)$/.test(syntax) && /_answer(?:\.\w+)*\?/.test(text))
    )
      return true;
    if (SHOWS_NEXT.test(text)) {
      intoBlock(own, i, text);
      return false;
    }
    const { text: written } = statements[i];
    if (TAKES_APART.test(text) && !own.gives.has(i)) return !takesApart(own, i);
    const form = MUST_BE.exec(text)?.[1];
    if (form && wantsOne(form)) return true;
    // `if let answer = ask(q)`, `if answer, err := ask(q); err == nil`
    if (
      /^(?:else\s+)?(?:if|unless|elsif|while|until|guard)\b/.test(text) &&
      !/^(?:else\s+)?(?:if|while|guard)\s+(?:let|var|case)\b|:=|^if\s[^;=]*=[^;=][^;]*;/.test(
        written
      )
    )
      return true;
    if (heads.has(i)) {
      if (/(?:=>?|\bdo:)[^=]*_answer/.test(text)) giveBack(own, i, true);
      return false;
    }
    if (hasAnswer(assignmentIn(text)?.right ?? '')) {
      for (const name of assignmentIn(written)?.names ?? [])
        if (!(syntax === 'go' && /^(?:err|_$)/.test(name))) {
          add(own.held, lastRoot(name));
          if (/\w\./.test(name)) holdIn(own, i, lastRoot(name));
        }
      return false;
    }
    if (isLoop) {
      for (const name of boundIn(written, syntax)) add(own.held, name);
      return false;
    }
    intoBlock(own, i, text);
    const isReturn = /^return\b/.test(text);
    if (!isReturn && !IS_ALONE.test(text))
      return /^(?:ruby|elixir)$/.test(syntax) || !IS_MADE.test(text);
    if (
      isReturn ||
      (GIVES_LAST.test(syntax) && (isArm(code, i) || isLast(code, i)))
    )
      giveBack(own, i, isReturn);
    return false;
  };

  for (let round = 0; isChanged; round++) {
    if (round > MAX_ROUNDS) return true;
    isChanged = false;
    for (const own of files)
      for (const i of own.code.statements.keys()) {
        const text = marked(own, i);
        if (text.length > MAX_TEXT) return true;
        if (!hasAnswer(text)) {
          // It asks in a way that is not read.
          if (own.asks.has(i)) return false;
          continue;
        }
        if (partsOf(own.code, i, text).some((part) => mayJudge(own, i, part)))
          return false;
      }
  }
  // One that nobody calls is there for something that is not seen.
  const isCalled = (name: string) =>
    files.some(({ code }) =>
      code.statements.some(
        ({ text }, i) =>
          bare(code.heads.get(i)?.name ?? '') !== name &&
          wordsOf(text).includes(name)
      )
    );
  return [...giving].every((name) => IS_TEXT_OF.test(name) || isCalled(name));
}
