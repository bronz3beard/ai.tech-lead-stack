/**
 * Whether an eval only shows the answers of the model, in the languages that
 * are not parsed. The answers are followed from where the eval asks for them,
 * through its names and functions. A use that neither shows them nor hands them
 * on may judge them: a comparison, a scorer, a file for another step. Read with
 * text patterns. Pure.
 */
import { ANSWER } from './language-answer';
import {
  formsOf,
  isArm,
  isNothing,
  mustBeOne,
  partsOf,
  TAKES_APART,
  withoutLoops,
} from './language-arms';
import {
  assignmentIn,
  boundIn,
  type Call,
  callsIn,
  pathsIn,
  rootOf,
} from './language-expressions';
import { failsUnread, isReader, WANTS_NO_ERROR } from './language-forms';
import type { Unit } from './language-links';
import {
  asksForSome,
  isPart,
  isSize,
  isWhole,
  linesWithoutLooks,
  looksBy,
  looksByName,
  OWN,
  type Sign,
  signOf,
  withAnyText,
  withoutLooks,
  withoutRates,
} from './language-looks';
import { TYPES } from './language-near';
import {
  type Code,
  closing,
  codeIn,
  split,
  type Statement,
  type Syntax,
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
  /^(?:(?:System\.(?:out|err)|Console(?:\.(?:Out|Error))?|\$?std(?:out|err)|STD(?:OUT|ERR)|fmt|io|IO|Kernel|\w*[lL]og(?:ger|s|ging)?|LOG(?:GER)?|os\.Std(?:out|err)|Debug|Trace|tb?|this|self)\.)*(?:e?[pP]rint\w*!?|[pP]uts|pp?|Write(?:Line|String)?(?:Async)?|write(?:ln)?|echo|inspect|[iI]nfo\w*!?|[dD]ebug\w*!?|[wW]arn\w*!?|[tT]race\w*!?|(?<=[lL]og\w*\.)[eE]rror\w*|dbg!|[lL]og[f!]?|var_dump|var_export|print_r|dump|dd|NSLog)$/;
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
/** `it must "answer" in {`, `"An asker" should {`: the name of a test. */
const NAMES_A_TEST =
  /(?:\b(?:it|they)|")\s+(?:should|must|can)\s+(?:"[^"\n]*"\s+(?:in|taggedAs)\b|\{)/g;
/** Something that only wants an error: `assertThrows(…, () -> ask(q))`. */
const WANTS_ERROR =
  /assert_?(?:Throws\w*|Fails(?:With)?|raises?)\b|\b(?:shouldThrow\w*|\w*ThrownBy|raise_error|throwsA|throws:|(?<=\bassert!\(\s*[^!\s].*)is_err\(|(?:unwrap|expect)_err|(?<!@)Throws\w*(?=[<(]))/i;
/** They give the same in another form, or go through it. */
const KEEPS =
  /^(?!\w*valid)(?:associate\w*|\w*(?:format|sprint|json|encode|marshal|seriali[sz]e|generate|dump|map|join|replace|(?<![a-z])gsub|split|substr|slice|trim|strip|upper|lower|chomp|squish)\w*|get\w*|fetch|at|nth|take|drop|limit|first|last|truncate|ellipsis|ofNullable|wordwrap|str_?pad|(?:pad|l|r)\w*just|collect\w*|select|reduce|fold\w*|zip|sort\w*|to\w+|of|(?:\w*(?:list|map|set|array|sequence|copy)|value)Of\w*|Pair|Ok|Some|array_\w+|async\w*|spawn|clone|close|fields|copy|merge|peek|tap|copyOf\w*|plus|concat|on(?:Failure|Success)|filterNotNull|whereType)[?!]?$/i;
/** They may give a part: `answer.get("city")`, `answer.toInt()`. */
const CUTS = /^(?:get|fetch|to|at$|slice|sub)/i;
/** They wait for an answer: `block_on(ask(q))`, `Task.WhenAll(answers)`. */
const WAITS =
  /^(?:block(?:_on|ing)?|buffer\w*|\w*timeout|\w*wait\w*|when_?all|(?:try_)?join_all)$/i;
/** `assert.JSONEq(t, want, a)` */
const ASSERTS = /(?:^|\.)(?:assert|require|should)/i;
/** They stop on an answer that is not there. */
const UNWRAPS =
  /^(?:unwrap\w*|expect|context|with_context|map_err|ok_or\w*|orElse\w*|or_else)$/;
const IS_UNWRAP = /^(?:unwrap|expect|orElseThrow)$/;
/** They look whether there is an answer, and give it back. */
const GIVES_BACK = /unwrap|require|^(?:check|assert)NotNull$/i;
/** Elixir: `Map.new(cases, fn c -> {c, ask(c)} end)` */
const COLLECTS = /^(?:Map|MapSet|Keyword)\.new$/;
const ADDS =
  /^(?:add|push|append|put|set|insert|store|array_push|TryAdd|Enqueue)(?:All|Task|_?back|Last)?!?$/i;
/** Kotlin: `channel.send(a)`, and `for (a in channel)` later. */
const SENDS = /chan\w*\.(?:trySend|send)$/i;
/** What is written into: the screen, or a text that is still to be used. */
const WRITER =
  /std_?(?:out|err)|\bSystem\.(?:out|err)\b|\bConsole\.(?:Out|Error)\b|\bString(?:Builder|Buffer|IO|(?:::|\.)new)\b|\bbytes\.Buffer|\bstrings\.Builder/i;
/** `cases.each do |c|`, `cases.forEach {}` */
const IS_LOOP = /\.\s?(?:for_?)?each\w*\s*(?:\(|\{|do\b)/i;
const EACH = /^(?:each\w*|for_?each\w*)$/i;
/** What their function says of each answer is all that they say. */
const OF_EACH =
  /^(?:(?:for_?|array_)?all|any|array_any|every|none|some|one|count|exists|(?:all|any|none)_?match|all_?satisfy|(?:does_?not_?)?contain(?:s|sFunc)?|IndexFunc|is_(?:some|ok)_and|is_none_or)\??$/i;
/** `answers.all { … }`, `answers.filter { … }.size`, and Ruby's
 * `expect(answer).to satisfy { … }`. */
const ON_ANSWERS = '_answer(?:[\\w.?!]|\\(\\s*\\)){0,99}';
const BLOCK =
  '(?:\\(\\s*(?:\\w+:\\s*)?\\{\\}\\s*\\)|(?:\\(\\s*\\))?\\s*\\{\\})';
const SOME =
  '[fF]ilter\\w*|select|reject|partition|DeleteFunc|find\\w*|first\\w*|last\\w*|detect';
const OF_EACH_IN_BLOCK = new RegExp(
  `${ON_ANSWERS}\\.\\s?(?:all|any|every|none|one|count|contains|allSatisfy)\\??${BLOCK}|\\bexpect\\(\\s*_answer[\\w.]{0,99}\\s*\\)\\.\\w+\\s+satisfy\\s*\\{\\}`
);
/** They give some of the answers as they are. */
const SOME_OF = new RegExp(`^(?:array_)?(?:${SOME}|[wW]here)$`);
const SOME_IN_BLOCK = new RegExp(
  `(\\b${ON_ANSWERS})\\.\\s?(${SOME}|onEach)${BLOCK}`
);
/** They give a list of them, or go on with one. */
const LISTS_SOME =
  /^(?:array_)?(?:[fF]ilter|select|reject|partition|DeleteFunc|[wW]here)/;
const IS_LISTED = /_answer(?:\.\w+)*\.some\b/;
const ONE_OF = /^(?:first|last|find|get|at|nth|single|pop|join|reduce|fold)/i;
/** Ruby: `let(:answer) { ask(q) }`, `subject { … }` */
const LAZY = /^(?:let|(subject))!?\s*(?:\(\s*:(\w+)\s*\))?\s*\(_answer/;
/** Ruby and Elixir: `check a` */
const CALLS_BARE =
  /^(\w+[?!]?) (?![=(+\-*/<>&|?.{])((?:(?! (?:if|unless) ).)+)/;
/** They stop an eval. What they are given beside a check that only looks
 * whether there is an answer is what they say, and no other check. */
const STOPS =
  /^(?:Fatal\w*|Error\w*|Skip\w*|fail\w*|Fail\w*|XCTFail|flunk|panic!?|abort|die|error|fatalError|raise|throw|bail!|anyhow!)$/;
const EXITS = /^(?:exit\w*|halt)$/i;
const IS_THROWN = /\b(?:throw|raise)\s+(?:new\s+)?$/;
/** They want what they are given to hold: `assertTrue(…, "got: " + a)` */
const WANTS_TRUE =
  /^(?:(?:XCT|debug_)?assert(?:_?(?:true|false|that))?!?|(?:is_?)?(?:true|false)|expect|ensure!?|require|check|precondition|that|ok)$/i;
/** `assert a != "", "got #{a}"` */
const MESSAGE =
  /^((?:assert|refute|expect|_own)[^"'`]*),\s*(?:\w+:\s*)?(["'`])[^"'`]*_answer[^"'`]*\2/;
/** `assert got != "", want` */
const BARE_MESSAGE = /^((?:assert|refute)\s!?_own),.*/;
/** `raise "no answer: #{a}"`, or only a text: `check(…) { "got $a" }` */
const IS_MESSAGE =
  /^(?:["'`]|(?:throw|raise|abort|die|fail|flunk)\b(?!.*\s(?:if|unless)\s.*_answer))/;
/** The answer itself is a yes or a no: `is_refund(q)`, `refund?(q)` */
const IS_YES_NO = /(?:^|\W)(?:is|has|can|should)(?=[A-Z_])\w*$|\?$/;
/** A block has nothing for no answer, or the eval goes on only with one. */
const WANTS_ANY = /^guard\s+(?:let|var)\b|^let\s+Some\b[^=]*=[\s\S]*\belse\b/;
/** The parameters of a function without a name, in Dart `(a) { … }`. */
const LAMBDA =
  /(\w+|\([^()]*\))\s*(?:async\s*)?(?:->|=>)|\|([^|]*)\||\bfn\b([^>]*)->|\bfunc(?:tion)?\s*\(([^()]*)\)|^\s*\(?([\w\s,]+)\)?\s+in\b|(?<=(?:^|[(,])\s{0,9})\(([\w\s,]*)\)\s*(?:async\s*)?\{\}/g;
/** What a block gets stands first in it: `a -> println(a)`, `a in print(a)`. */
const PARAMS: Partial<Record<Syntax, RegExp>> = {
  kotlin: /^\(?[\w,:<>? ]*\)?\s?->\s*/,
  swift: /^\(?[\w,:<>? ]*\)?\s?(?:->[\w<>? ]*)?\bin(?:\s+|$)/,
};
/** What their block gives is dropped. */
const DROPS =
  /^(?:(?:await|return|try)\s+)*(?:\[[^[\]]*\]\s*\.\s*)?(?:[\w$]+(?:\([^()]*\))?\s*(?:\.|::)\s*)*(?:each\w*|for_?each\w*|test\w*|it|describe|context|scenario|specify|example|group(?!\.)|runBlocking|runTest|launch|Task|spawn|thread|times|step|block_on)\b/i;
const CONTROL =
  /^(?:\W*(?:else|if|unless|for|foreach|while|until|loop|switch|match|case|when|try|do|catch|rescue|finally|ensure|begin|with|using|defer|go|guard|lock|synchronized|let\b[^=]*=\s*(?:match|if))\b|\W*$)/;
/** A print calls these for an object: `func (r Result) String() string`. */
const IS_TEXT_OF = /^_*(?:to_?s(?:tring)?|String|inspect|description)$/i;
/** Nobody calls these. */
const STARTS = /\bmain\b|test|\bFact\b|\bTheory\b/i;
const IS_LAMBDA = /[=-]>|\bfunc(?:tion)?\b|\bfn\b|\||\)\s?\{\}/;
/** `(c) => c.got = _answer` */
const SETS_IN_LAMBDA =
  /(?:[-=]>|\|)\s*(\w+)(?:[!?]?\.\w+|\[[^[\]]*\])\s*=(?![=>~])[^=]*?\b_answer\b/;
/** Java: `c.setGot(_answer)` */
const SETTER = /(?<![\w.])(\w+)\.set([A-Z]\w*)\(\s*(_answer\b[\w.]*)\s*\)/g;
/** An answer beside a sign that compares, or pinned: `^answer`. */
const COMPARES =
  /_answer(?:[\w.?!]|\([^()]*\)|\[[^[\]]*\])*[\s)]*(?:[!=]==?|=~|!~|[<>]=?\s)|(?:[!=]==?|=~|!~|\s[<>]=?|\bin)[\s(]*_answer|\^_answer/;
/** A list, a map or an object that holds an answer. */
const LITERAL =
  /(?:(?<![\w.<>&*[\]])(?:new\s+)?[\w.<>&*[\]]{0,99}\s?%?\{|(?<![\w)\]>])\[|(?<![\w)\]>?!]\s?)\()([^(){}[\]]*_answer[^(){}[\]]*)[)}\]]/g;
const ASKS = new RegExp(`${COMPARES.source}|&&|\\|`);
/** `answer.isEmpty` */
const LOOKS_AT = /_answer(?:\.\w+)*\.(?:is|has)[A-Z_]\w*/;
/** `string(a)`, `String(describing: a)`, `String::from(a)`: the same text, and
 * `float64(len(a))`: the same number. */
const IS_SAME =
  /^(?:string|String(?:::from)?|strval|[fF]loat\d*|[dD]ouble|CGFloat|Decimal)$/;
/** Nothing is done with it, or it is only made: `String answer;` */
const IS_ALONE =
  /^(?:(?:await|try[?!]?|_\s*=|new|\()\s*)*_answer(?:[\w.?!;)\],]|\s\.|\(\)|\s*\{\})*$/;
const IS_MADE =
  /^(?!return\b)(?:[\w<>[\],.?]+\s+)+_answer(?:\.\w+)?\s*(?:[:\s][^=(]*)?;?$/;
/** Go: `answer string` stands in it. */
const IS_STRUCT = /\bstruct\s*\{\}$/;
/** `var all, filled []string` */
const IS_VAR = /^var\s[^=]*$/;
/** A name that may hold an answer: `a`, `this.a`, `$a`, but not `x.a` or
 * `a = …`. */
const NAMED =
  /(?<![\w.]|(?<!:):|\w::(?!\$))(?:(?:\$?this|self)\s?\??\.\s?|[@$]{1,2})?(\$0|[\p{L}_]\w*)(?!\w|\s*:(?!:)|\s*=(?![=~>]))/gu;
/** What a loop goes over, without its own names: `for (q, a) in answers`. */
const LOOPS_OVER =
  /^(for(?:each)?\b\s*\(?)(?!\s*case\b)[^;=]*?\s(?:in|:|<-)(?=\s)/;
/** PHP: `foreach ($answers as ['q' => $q, 'a' => $a])`, Elixir:
 * `for {q, a} <- answers` */
const listedIn = (loop: string) =>
  wordsOf(
    /\bas\s+(?:list\(|\[)([^\])]*)|^for\s+([^;]*?)\s<-\s/
      .exec(loop)
      ?.slice(1)
      .join('') ?? ''
  );
/** A block or a function gives what stands last in it. */
const GIVES_LAST = /^(?:ruby|elixir|rust|kotlin|swift)$/;
/** Ruby: it stands in the `begin` above it. */
const IS_CLAUSE = /^(?:rescue|ensure)\b/;
/** Words of a text, not only the signs between two parts. */
const SAYS = /(["'`])\s{3,}\1/;

const bare = (name: string) => name.replace(/[?!]$/, '');
const hasAnswer = (text: string) => /\b_answer\b/.test(text);
/** `answers` of `this.answers.all`. */
const lastRoot = (name: string) => rootOf(name.replace(/^(?:this|self)\./, ''));
const wordsOf = (text: string): string[] => text.match(/[\p{L}_]\w*/gu) ?? [];
/** The names in `a -> …` and `(String q, String a) -> …`. */
const lambdaIn = (text: string) =>
  [...text.matchAll(LAMBDA)].flatMap((m) => {
    const params = m.slice(1).find(Boolean) ?? '';
    // Rust and Go name the type behind it, and others take it apart.
    return /[{:]/.test(params) || /^func\b/.test(m[0])
      ? wordsOf(params)
      : params
          .split(/<[^<>]*>/)
          .join('')
          .split(',')
          .flatMap((part) => wordsOf(part).slice(-1));
  });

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
  /** Names that hold an answer, and how much of it. */
  held: Map<string, Sign>;
  /** Those of them that hold only answers that are there: `filled`. */
  filled: Set<string>;
  /** Statements that read an answer of a certain form. */
  reads: Set<number>;
  /** Statements that only look whether there is an answer. */
  looks: Set<number>;
  /** Those that say what their block says of each answer. */
  ofEach: Set<number>;
  /** Those that stop the eval, or say why, with an answer in their text. */
  says: Set<number>;
  /** Names of patterns that any text fits. */
  patterns: Set<string>;
  /** Names of what is written into. */
  writers: Set<string>;
  /** Statements whose block gets an answer from them. */
  gets: Map<number, Sign>;
  /** Statements whose block gives an answer to them. */
  gives: Map<number, Sign>;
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

const codeOf = ({ file, lexed }: Unit) =>
  codeIn({ file, lexed: withAnyText({ file, lexed }) });
/** A statement, and those that it stands in. */
function upFrom({ statements }: Code, i: number): number[] {
  const all: number[] = [];
  for (let p = i; p >= 0 && all.length < MAX_NESTED; p = statements[p].parent)
    all.push(p);
  return all;
}
/** The same as it is read here: C# and Dart `await for (final a in answers())`,
 * Elixir `answers |> case do`. */
const inOneForm = (code: Code): Code => ({
  ...code,
  statements: code.statements.map((s) => ({
    ...s,
    text: s.text
      .replace(/^await\s+(?=for(?:each)?\b)/, '')
      .replace(
        /^((?:\w+\s*=\s*)?)([\s\S]*\S)\s*\|>\s*case\s+do$/,
        '$1case $2 do'
      )
      // A record in Dart: `r.$2`
      .replace(/\.\$(\d)/g, '[$1]'),
  })),
});
/** The code without what only looks like a function: `has($a, "b") => 1` in a
 * `match`. */
const withoutArms = (code: Code): Code => ({
  ...code,
  heads: new Map([...code.heads].filter(([i]) => !isArm(code, i))),
  named: new Map(
    [...code.named].map(([name, all]) => [
      name,
      all.filter(({ index }) => !isArm(code, index)),
    ])
  ),
});

interface Eval {
  /** The eval, then what stands beside it. */
  units: readonly Unit[];
  asked: readonly Asked[];
}
/** What an eval does with the answers: something in it may judge them, or all
 * that it asks is whether there are any, or it only shows them. */
export type Done = 'judges' | 'looks' | 'shows';
export const onlyShows = (own: Eval): boolean => doneIn(own) === 'shows';
export function doneIn({ units, asked }: Eval): Done {
  if (asked.length === 0) return 'judges';
  const [own] = units;
  if (!codeOf(own)) {
    const body = own.body.replace(NAMES_A_TEST, '');
    const rest = linesWithoutLooks(body);
    if (MAY_JUDGE.test(rest)) return 'judges';
    return rest === body ? 'shows' : 'looks';
  }
  const files = units.flatMap((unit): Own[] => {
    const { file } = unit;
    const read = codeOf(unit);
    if (!read) return [];
    const code = withoutArms(inOneForm(withBlocks(read)));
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
    const writers = new Set(
      code.statements.flatMap(({ text }) =>
        WRITER.test(text)
          ? (assignmentIn(text)?.names ??
            /^var\s+(\w+)/.exec(text)?.slice(1) ??
            [])
          : []
      )
    );
    // `var any = regexp.MustCompile("\\S")`
    const patterns = new Set(
      code.statements.flatMap(({ text }) => {
        const set =
          /["'`]\*/.test(text) &&
          assignmentIn(text.replace(/^@(\w+) /, '$1 = '));
        return set && asksForSome(set.right) ? set.names.map(bare) : [];
      })
    );
    return [
      {
        code,
        words,
        asks,
        writers,
        patterns,
        held: new Map(),
        filled: new Set(),
        gets: new Map(),
        gives: new Map(),
        reads: new Set(),
        looks: new Set(),
        ofEach: new Set(),
        says: new Set(),
      },
    ];
  });
  // Nobody can tell what is done in one that is too large to be read.
  const size = files.reduce((sum, f) => sum + f.code.text.length, 0);
  if (size > MAX_SIZE) return 'shows';
  const types = new Set(
    units.flatMap(({ body }) =>
      [...body.matchAll(TYPES)].map((m) => (m[1] ?? m[2]).split('.').at(-1)!)
    )
  );
  /** The functions of the eval that give back an answer. */
  const giving = new Map<string, Sign>();
  const functionsOf = (name: string) =>
    files.flatMap((f) =>
      (f.code.named.get(name) ?? f.code.named.get(bare(name)) ?? [])
        .slice(0, MAX_CALLS)
        .map((fn) => ({ f, fn }))
    );
  let isChanged = true;
  /** A name or a place gets the answer in a text. One that gets more than one
   * kind may hold a part. */
  const hold = <T>(held: Map<T, Sign>, key: T, text = ANSWER) => {
    // Elixir: `def filled?(nil), do: false`
    if (key === 'nil') return;
    const sign = signOf(text);
    const known = held.get(key);
    const now = known === undefined || known === sign ? sign : '.member';
    isChanged ||= known !== now;
    held.set(key, now);
  };
  /** Names of what only says whether there is an answer: `ok := a != ""`, and
   * functions that look. */
  const looking = new Set<string>();
  const look = ({ code, looks, ofEach }: Own, i: number) => {
    looks.add(i);
    for (const p of upFrom(code, i)) {
      const fn = code.heads.get(p);
      if (fn) looking.add(bare(fn.name));
      if (ofEach.has(p)) looks.add(p);
    }
  };
  /** The statement looks, or it stands in what runs when one did. */
  const isAfterLook = ({ code, words, looks }: Own, i: number) => {
    for (const p of upFrom(code, i)) {
      if (looks.has(p)) return true;
      if (code.heads.has(p)) return false;
      if (words[p].some((w) => looking.has(w))) return true;
    }
    return false;
  };

  /** The text of a statement, with `_answer` for each answer in it. */
  const marked = (
    { code, words, asks, held, filled, gets, gives, reads, patterns }: Own,
    i: number
  ) => {
    const { statements, syntax } = code;
    const isInner = statements[i].parent === i - 1 && !isArm(code, i);
    // `let` is no name of a call elsewhere.
    let text = statements[i].text.replace(/\.let(?=\s*\()/g, '.also');
    // Kotlin and Swift: `a -> println(a)` in a block that gets answers.
    const params = isInner && PARAMS[syntax];
    if (params) text = text.replace(params, '');
    text = text
      // Ruby: what a block gets, and `is_expected.to eq "a"`.
      .replace(/^\|[^|]*\|\s*/, '')
      // `yield return ask(q)`, Kotlin: `emit(ask(q))`
      .replace(
        /(?<=^|\)\s{0,9})(?:yield(?:\s+return)?|emit)\b(?=[\s(])/,
        'return'
      )
      .replace(/\bis_expected\b/g, 'expect(subject)');
    const head = code.heads.get(i);
    if (head) {
      // What stands behind the parameters: `= asker.ask(q)`.
      const from = text.indexOf(head.name) + head.name.length;
      const open = /^\s*(?:<[^()]*>\s*)?\(/.exec(text.slice(from));
      text = text.slice(
        open ? closing(text, from + open[0].length - 1) + 1 : from
      );
    }
    for (const name of words[i])
      if (patterns.has(name))
        text = text.replace(
          new RegExp(`[$@]?\\b${name}\\b`, 'g'),
          'RegExp("*")'
        );
    if (syntax === 'php' && reads.size > 0)
      text = text.replace(/\bjson_last_error(?:_msg)?\(\)/g, `${ANSWER}.made`);
    // Those that stand in it: an eval may have thousands of names.
    const own = words[i].filter((w) => asks.get(i)?.has(w) || giving.has(w));
    const names = words[i].filter((w) => held.has(w));
    if (words[i].includes('is_expected') && held.has('subject'))
      names.push('subject');
    // Without the cases of a long list, but not without `{}` for a block.
    for (let n = 0; n < 3 && text.length > MAX_TEXT; n++)
      text = text.replace(IN_BRACKETS, (all) =>
        wordsOf(all).some((w) => own.includes(w) || held.has(w)) ? all : '0'
      );
    // It stays too long, whatever is made of its calls.
    if (text.length > MAX_TEXT * 4) return text;
    const calls = new Set([...own, ...names]);
    // Not the last `all` of `all.iter().all(…)`.
    const isTheirs = ({ name, from }: Call) =>
      own.includes(bare(name)) ||
      (calls.has(name) && !text.startsWith(`${name}.`, from));
    for (let n = 0; n < MAX_CALLS && calls.size > 0; n++) {
      const call = callsIn(text).find(isTheirs);
      if (!call) break;
      const name = bare(call.name);
      const isYesNo = own.includes(name) && IS_YES_NO.test(call.name);
      const sign = isYesNo ? '.member' : (held.get(name) ?? giving.get(name));
      text = put(text, call, ANSWER + (sign ?? ''));
    }
    // `replier.reply "q"`, `&Shop.Ask.ask/1`, `cities.map(ask)`
    const rest = /ruby|elixir/.test(syntax)
      ? '(?:\\/\\d|[ \\t]+["\'\\w:@][^)\\]}]*)?'
      : '';
    if (own.length > 0)
      text = text.replace(
        new RegExp(
          `(?<![@$\\w])(?:[@$\\w]|\\([^()]*\\)|[?!]?\\s?(?:\\.|::)\\s?){0,99}(?<!\\w)((?:${own.join('|')})\\b[?!]?)(?!\\s*[:=(])${rest}`,
          'g'
        ),
        (_, name: string) =>
          ANSWER +
          (IS_YES_NO.test(name) ? '.member' : (giving.get(bare(name)) ?? ''))
      );
    const around = upFrom(code, statements[i].parent);
    const ofBlock = gets.get(around.find((p) => gets.has(p)) ?? -1);
    if (ofBlock !== undefined) names.push('it', '$0');
    if (names.length > 0)
      text = text.replace(NAMED, (all, name: string) =>
        names.includes(name)
          ? `${ANSWER}${filled.has(name) ? '.some' : ''}${held.get(name) ?? ofBlock ?? ''}`
          : all
      );
    // `Enum.all?(answers, &(&1 != ""))`
    if (syntax === 'elixir' && hasAnswer(text))
      text = text.replace(/&1\b/g, ANSWER);
    if (/^(?:ruby|elixir)$/.test(syntax))
      text = text.replace(CALLS_BARE, (all, name: string, args: string) =>
        functionsOf(name).length > 0 ? `${name}(${args})` : all
      );
    const given = gives.get(i);
    const isCase = syntax === 'ruby' && TAKES_APART.test(text);
    if (given === undefined || isCase) return text;
    // Elixir: `wrong = for q <- all, a = ask(q) do`
    if (syntax === 'elixir' && /\bfor\s[\s\S]*\sdo$/.test(text))
      return text.replace(/\s+do$/, `, do: (${ANSWER}${given})`);
    // `answers = cases.map { … }`: what stands last in the block.
    return text.includes('{}')
      ? text.replace(/\{\}(?![\s\S]*\{\})/, `(${ANSWER}${given})`)
      : text.endsWith('begin')
        ? text.replace(/begin$/, ANSWER + given)
        : `${text.replace(/\s*(?:\bdo\b.*|\{\s*\|.*)$/, '')}(${ANSWER}${given})`;
  };

  /** What is given back in statement `i`: to the block it stands last in, or
   * to those that call the function. */
  const giveBack = (
    { code, gives }: Own,
    i: number,
    text: string,
    isReturn: boolean
  ) => {
    const { statements, heads } = code;
    let p = heads.has(i) ? i : statements[i].parent;
    // `let answer = match ask(q) { Ok(a) => a, … }`
    const goesOn = ({ text }: Statement) =>
      isReturn
        ? CONTROL.test(text) || IS_LOOP.test(text)
        : CONTROL.test(text) && !assignmentIn(text);
    while (p >= 0 && !heads.has(p) && goesOn(statements[p]))
      p = statements[p].parent;
    if (p < 0) return;
    const fn = heads.get(p);
    if (!fn) {
      if (!DROPS.test(statements[p].text)) hold(gives, p, text);
    } else if (!STARTS.test(statements[p].text))
      hold(giving, bare(fn.name), text);
  };

  /** Statement `i` stands last in its block. */
  const isLast = ({ statements, text }: Code, i: number) => {
    const { parent, end, last } = statements[i];
    const next = statements[last + 1];
    return (
      next?.parent !== parent ||
      IS_CLAUSE.test(next.text) ||
      text.slice(end, next.at).includes('}')
    );
  };
  /** What a call that gets an answer does with it: `judges` when it may judge
   * it, `ends` when it shows it or hands it to a function that is read by
   * itself, and the sign of what it gives back when that is the answer in some
   * form; null without an answer. */
  const useOf = (
    own: Own,
    i: number,
    text: string,
    c: Call
  ): 'judges' | 'ends' | Sign | null => {
    const { statements } = own.code;
    const around = statements[statements[i].parent]?.text ?? '';
    const before = text.slice(0, c.from);
    const to = text
      .slice(c.from, c.close - c.args.length)
      .replace(/<[^()]*>\($/, '(');
    const isPiped = /_answer[\w.]*\s*\|>\s*$/.test(before.slice(-99));
    const isOn = isPiped || hasAnswer(to);
    if (!isOn && !hasAnswer(c.args)) return null;
    if (COMPARES.test(c.args)) return 'judges';
    // The body of a web response holds the answer, in whatever form.
    const isBody = /\bbody\b/i.test(statements[i].text);
    const read = isBody ? '' : '.made';
    if (isReader(c.name) && !isBody) own.reads.add(i);
    const args = split(c.args);
    // `fmt.Fprintln(w, answer)`, `b.WriteString(answer)`
    const isFirst = /^[Ff](?:print|write|put)/.test(c.name);
    const [writer = ''] = pathsIn(isFirst ? args[0] : to);
    const isWriter = own.writers.has(writer);
    if (isWriter) hold(own.held, writer);
    // One that holds an answer already is one by its name too.
    if (isWriter || (writer === ANSWER && !isOn)) return 'ends';
    if (isFirst) return WRITER.test(writer) ? 'ends' : 'judges';
    if (SHOWS.test(c.path) || SHOWS_IN_COMMAND.test(c.path)) return 'ends';
    const functions = functionsOf(c.name);
    const given = [isPiped ? ANSWER : '', ...args].filter(Boolean);
    if (functions.length > 0) {
      if (isOn && !isPiped) return 'judges';
      for (const { f, fn } of functions)
        for (const [n, arg] of given.entries()) {
          if (!hasAnswer(arg)) continue;
          const label = /^(\w+)\s*(?::(?!:)|=(?![=>~]))/.exec(arg)?.[1];
          const param = fn.params.find((p) => p.name === label) ?? fn.params[n];
          if (param) hold(f.held, param.name, arg);
        }
      return 'ends';
    }
    const isSaid =
      STOPS.test(c.name) ||
      IS_THROWN.test(before) ||
      (WANTS_TRUE.test(c.name) &&
        args.some(
          (arg) =>
            !hasAnswer(arg) &&
            wordsOf(arg).some((w) => w === OWN || looking.has(w))
        ));
    if (isSaid) {
      own.says.add(i);
      return 'ends';
    }
    const looks = () => {
      look(own, i);
      return 'ends' as const;
    };
    /** How much of the answer the call gets. */
    const sign = signOf(isOn ? to : c.args);
    if (isOn && UNWRAPS.test(c.name)) {
      if (IS_UNWRAP.test(c.name) && !isPart(sign)) looks();
      return sign;
    }
    const isLook =
      // `exit(wrong.size)`
      (EXITS.test(c.name) && sign === '.length') ||
      looksBy({ ...c, args: given }) ||
      // Swift: `try XCTUnwrap(a)`, `try #require(a)`
      c.name === 'XCTUnwrap' ||
      (c.name === 'require' && before.endsWith('#') && given.length === 1) ||
      // `"".equals(a)`, `[nil, ""].include?(a)`
      (/(["'])\1\s?\.$/.test(before) && /equal/i.test(c.name)) ||
      asksForSome(/(?<!\S)\[[^[\]]*\]\.\w+\??\($/.exec(to)?.[0] ?? '');
    if (isLook)
      return looks() &&
        GIVES_BACK.test(c.name) &&
        !/(?:^|[-=]>)\s*$/.test(before)
        ? sign
        : 'ends';
    // `json.Unmarshal([]byte(answer), &reply)`
    const filled = /&(\w+)\s*$/.exec(c.args)?.[1];
    if (filled) hold(own.held, filled, ANSWER + read);
    if (filled && isReader(c.name)) return read;
    // `answers.forEach(System.out::println)`
    const isShower = (arg: string) =>
      SHOWS.test(
        arg
          .replace(/^&|\/\d$/g, '')
          .replace(/::/g, '.')
          .replace(/^\./, '')
      );
    if (isOn && c.args.trim() !== '' && args.every(isShower)) return 'ends';
    if (ADDS.test(c.name) || SENDS.test(c.path)) {
      const list = pathsIn(/^\w+\s*\(/.test(to) ? args[0] : to)[0] ?? '';
      // `out.append(q).append(answer)`, `Map.put(answers, …)`
      if (isOn || /^\p{Lu}/u.test(list)) return '';
      if (list) hold(own.held, lastRoot(list), c.args);
      if (list && isAfterLook(own, i)) own.filled.add(lastRoot(list));
      return 'ends';
    }
    // `answers.filter(Evals::isFilled)`, `Enum.all?(answers, &filled?/1)`
    const byName = args.flatMap((arg) =>
      functionsOf(/(\w+\??)(?:\/\d)?$/.exec(arg)?.[1] ?? '')
    );
    for (const { f, fn } of [
      ...byName,
      ...(isOn ? wordsOf(c.args).flatMap(functionsOf) : []),
    ])
      for (const p of fn.params) hold(f.held, p.name, isOn ? to : c.args);
    // `cases.map((c) => c.got = _answer)`: the cases hold them now.
    const [, one = ANSWER] = SETS_IN_LAMBDA.exec(c.args) ?? [];
    if (one !== ANSWER && lambdaIn(c.args).includes(one)) {
      // `Parallel.ForEachAsync(cases, c => …)`
      const list = pathsIn(to)
        .concat(pathsIn(args[0]))
        .find((path) => !/^\p{Lu}/u.test(path));
      for (const name of [one, lastRoot(list ?? one)]) hold(own.held, name);
    }
    const head = c.args.slice(0, c.args.search(IS_LAMBDA) + 1);
    if (isOn || hasAnswer(head))
      for (const name of lambdaIn(c.args))
        hold(own.held, name, isOn ? to : head);
    // `answers.filter(String::isBlank)`
    const isSome = SOME_OF.test(c.name);
    const isOfEach = OF_EACH.test(c.name);
    // PHP: `array_filter($all, 'isRight')`
    if (isSome && args.some((arg) => /^["'][^*]/.test(arg))) return 'judges';
    if ((isOn || isSome || isOfEach) && args.some(looksByName)) {
      look(own, i);
      return isOfEach || EACH.test(c.name) ? 'ends' : sign;
    }
    // It is read by itself, unless it is a function of what holds the answer.
    const isReadBySelf = byName.some(({ fn }) => fn.params.length > 0);
    if (isReadBySelf && (isSome || isOfEach)) return isOfEach ? 'ends' : sign;
    if (isOfEach || isSome) {
      const own = args.filter((arg) => IS_LAMBDA.test(arg) || /^&\(/.test(arg));
      if (own.some((arg) => hasAnswer(arg.replace(LAMBDA, ' '))))
        return 'judges';
      if (own.length > 0) return isOfEach ? 'ends' : sign;
    }
    if (EACH.test(c.name)) return 'ends';
    if (
      (KEEPS.test(c.name) && !isSize(c.name) && !ASSERTS.test(c.path)) ||
      COLLECTS.test(c.path) ||
      WAITS.test(c.name) ||
      (isBody && isReader(c.name)) ||
      types.has(c.name) ||
      (isOn && IS_LAMBDA.test(c.args)) ||
      (/\bnew\s+$/.test(before.slice(-99)) && !to.includes(')'))
    ) {
      const isCut = isOn && CUTS.test(c.name);
      if (isReader(c.name)) return isBody ? sign : '.made';
      return isCut && (!isWhole(c.name) || /["'/]/.test(c.args))
        ? '.member'
        : sign;
    }
    const isJudged =
      JUDGES.test(c.path) ||
      SAYS.test(c.args) ||
      args.filter(hasAnswer).length > 1 ||
      args.some((arg) => !hasAnswer(arg) && pathsIn(arg).length > 0) ||
      // `save(answer);`, but not in `data = begin … end`
      (!isOn &&
        /^\s*(?:(?:await|try[?!]?)\s+)*$/.test(before) &&
        !(
          GIVES_LAST.test(own.code.syntax) &&
          isLast(own.code, i) &&
          assignmentIn(around)
        ));
    if (isJudged) return 'judges';
    if (isSize(c.name) && given.length === (isOn && !isPiped ? 0 : 1))
      return isPart(sign) ? sign : '.length';
    // `retry(3, () => ask(q))`, `runBlocking { ask(q) }`
    const isRun = own.gives.has(i) || (!isOn && IS_LAMBDA.test(c.args));
    return isRun || IS_SAME.test(c.path) || (isOn && isWhole(c.name))
      ? sign
      : '.made';
  };
  /** The statement with `_answer` for all that is made of an answer, and
   * without what is done with it; null when a call in it may judge it. */
  const reduced = (own: Own, i: number, source: string): string | null => {
    let text = source;
    for (let n = 0; n < MAX_CALLS && hasAnswer(text); n++) {
      const before = text;
      if (OF_EACH_IN_BLOCK.test(text) || SOME_IN_BLOCK.test(text)) {
        intoBlock(own, i, text);
        own.ofEach.add(i);
      }
      text = withoutRates(
        text
          .replace(OF_EACH_IN_BLOCK, OWN)
          .replace(SOME_IN_BLOCK, (_, answers: string, name: string) =>
            LISTS_SOME.test(name) ? `${answers}.some` : answers
          )
      );
      const rest = withoutLooks(text, own.code.syntax);
      if (rest !== text) look(own, i);
      text = rest;
      for (const call of callsIn(text)) {
        const use = useOf(own, i, text, call);
        if (use === 'judges') return null;
        if (use === null) continue;
        const isSome =
          !isPart(use as Sign) &&
          !ONE_OF.test(call.name) &&
          (LISTS_SOME.test(call.name) ||
            IS_LISTED.test(text.slice(call.from, call.close)));
        const by = `${ANSWER}${isSome ? '.some' : ''}${use}`;
        text = put(text, call, use === 'ends' ? OWN : by);
        break;
      }
      text = text.replace(LITERAL, (all, inner) =>
        ASKS.test(inner) ? all : ANSWER + (all[0] === '(' ? signOf(inner) : '')
      );
      if (text.includes('|>'))
        text = text
          .replace(/(\bcase\s)?[^|;=]{0,300}\|>\s*_answer\b/g, `$1${ANSWER}`)
          .replace(/_answer[\w.]*\s*\|>\s*_own/g, OWN);
      if (text === before) break;
    }
    return text;
  };

  /** Takes the forms apart that an answer may have, unless they say more than
   * whether there is one: `when /Paris/`. */
  const takesApart = (own: Own, i: number): boolean => {
    const forms = formsOf(own.code, i);
    if (!forms) return false;
    if (forms.some(isNothing)) look(own, i);
    for (const form of forms)
      for (const name of pathsIn(form.replace(/:\w+/g, ' ')))
        if (!/^\p{Lu}/u.test(name)) hold(own.held, name);
    return true;
  };
  /** A part of a list holds an answer now: `cases.each { |c| c[:got] = … }`. */
  const holdIn = ({ code, held }: Own, i: number, name: string) => {
    const { statements, syntax } = code;
    for (const p of upFrom(code, statements[i].parent)) {
      const { text } = statements[p];
      const isLoop = /^for(?:each)?\b/.test(text);
      const names = isLoop
        ? boundIn(text, syntax)
        : lambdaIn(statements[p + 1].text);
      const isIt = name === 'it' && !CONTROL.test(text);
      if (!names.includes(name) && !isIt) continue;
      const own = isLoop
        ? text.replace(/^.*?(?::|\bin\b)/, '')
        : (assignmentIn(text)?.right ?? text);
      const [list] = pathsIn(own);
      if (list) hold(held, lastRoot(list));
      if (isIt) return;
    }
  };
  /** `answers.forEach { println(it) }`, `puts answers.count { |a| … }` */
  const intoBlock = ({ code, held, gets }: Own, i: number, text: string) => {
    const [to] =
      /^[\s\S]*?_answer[^;]*?(?:\{\}|\bdo\b|\{\s*\|)/.exec(text) ?? [];
    if (!to) return;
    hold(gets, i, to);
    const first = code.statements[i + 1]?.text ?? '';
    for (const name of [...lambdaIn(text), ...lambdaIn(first)])
      hold(held, name, to);
  };
  /** Whether a part of statement `i` may judge the answers in it. */
  const mayJudge = ({
    own,
    i,
    part,
    written,
  }: {
    own: Own;
    i: number;
    part: string;
    /** The same as it stands in the eval. */
    written: string;
  }): boolean => {
    const { code } = own;
    const { statements, syntax, heads } = code;
    if (!hasAnswer(part)) return false;
    const { text: here, parent } = statements[i];
    const around = assignmentIn(here) ? '' : (statements[parent]?.text ?? '');
    const both = `${here}\n${around}`;
    if (WANTS_ERROR.test(both) && !WANTS_NO_ERROR.test(both)) return false;
    if (syntax === 'go' && (IS_STRUCT.test(around) || IS_VAR.test(part)))
      return false;
    const lazy = syntax === 'ruby' && LAZY.exec(part);
    if (lazy) {
      for (const { held } of files)
        for (const name of lazy.slice(1)) if (name) hold(held, name, part);
      return false;
    }
    const { text: whole, names } = withoutLoops(
      part.replace(SETTER, '$1.$2 = $3'),
      syntax
    );
    for (const name of names) if (name !== ANSWER) hold(own.held, name);
    const isLoop = /^for(?:each)?\b/.test(part);
    // Its own names hold answers too, from the second round on.
    const rest = reduced(
      own,
      i,
      isLoop ? whole.replace(LOOPS_OVER, '$1') : whole
    );
    if (rest === null) return true;
    if (
      own.reads.has(i) &&
      failsUnread({ ...own, i, isShown: !hasAnswer(rest) })
    )
      return true;
    const saying = (_: string, wants: string) => {
      own.says.add(i);
      return wants;
    };
    const text = rest
      .replace(/\berr\w*\s*[!=]=\s*nil|\bnil\s*[!=]=\s*err\w*/g, '')
      .replace(
        /_answer(?!\.made\s?[!=])(?:[\w.?!]|\(\))*\s*[!=]==?\s*(?:null|nil)\b/g,
        'null'
      )
      .replace(MESSAGE, saying)
      .replace(BARE_MESSAGE, saying)
      .trim();
    if (!hasAnswer(text)) {
      // `ok := a != ""`
      if (own.looks.has(i))
        for (const name of assignmentIn(written)?.names ?? [])
          looking.add(name);
      return false;
    }
    if (IS_MESSAGE.test(text) && !COMPARES.test(text)) {
      own.says.add(i);
      return false;
    }
    if (WANTS_ANY.test(text)) look(own, i);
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
    if (TAKES_APART.test(text) && !own.gives.has(i)) {
      if (!takesApart(own, i)) return true;
      // Java: `var text = switch (answer) { … }`
      if (syntax !== 'ruby' && GIVES_LAST.test(syntax)) return false;
      if (!assignmentIn(text)) return false;
    }
    if (mustBeOne(text)) return true;
    // `if let answer = ask(q)`, `if answer, err := ask(q); err == nil`
    if (
      /^(?:else\s+)?(?:if|unless|elsif|while|until|guard)\b/.test(text) &&
      !/^(?:else\s+)?(?:if|while|guard)\s+(?:let|var|case)\b|:=|^if\s[^;=]*=[^;=][^;]*;/.test(
        written
      )
    )
      return true;
    if (heads.has(i)) {
      if (/(?:=>?|\bdo:)[^=]*_answer/.test(text)) giveBack(own, i, text, true);
      return false;
    }
    if (hasAnswer(assignmentIn(text)?.right ?? '')) {
      // Swift: `cases.forEach { $0.got = ask($0) }`
      const target = written
        .replace(/^\$0(?=\.)/, 'it')
        .replace(/^(\w+)\.set([A-Z]\w*)\(/, '$1.$2 = (');
      for (const name of assignmentIn(target)?.names ?? [])
        if (!(syntax === 'go' && /^(?:err|_$)/.test(name))) {
          const right = /[.[]/.test(name) ? ANSWER : assignmentIn(text)?.right;
          if (lastRoot(name) !== 'it') hold(own.held, lastRoot(name), right);
          const isMore = /<<|\+=|\[\]\s*=/.test(written);
          if (IS_LISTED.test(text) || (isMore && isAfterLook(own, i)))
            own.filled.add(lastRoot(name));
          if (/\w\./.test(name)) holdIn(own, i, lastRoot(name));
        }
      return false;
    }
    if (isLoop) {
      for (const name of [...boundIn(written, syntax), ...listedIn(written)])
        hold(own.held, name, text);
      return false;
    }
    intoBlock(own, i, text);
    const isReturn = /^return\b/.test(text);
    if (!isReturn && !IS_ALONE.test(text))
      return /^(?:ruby|elixir)$/.test(syntax) || !IS_MADE.test(text);
    if (
      isReturn ||
      (GIVES_LAST.test(syntax) && isLast(code, i)) ||
      (isArm(code, i) && (GIVES_LAST.test(syntax) || around.includes('=')))
    )
      giveBack(own, i, text, isReturn);
    return false;
  };

  for (let round = 0; isChanged; round++) {
    if (round > MAX_ROUNDS) return 'shows';
    isChanged = false;
    for (const own of files)
      for (const i of own.code.statements.keys()) {
        const text = marked(own, i);
        if (text.length > MAX_TEXT) return 'shows';
        if (!hasAnswer(text)) {
          // It asks in a way that is not read.
          if (own.asks.has(i)) return 'judges';
          continue;
        }
        const here = partsOf(own.code, i, own.code.statements[i].text);
        const judges = partsOf(own.code, i, text).some((part, n) =>
          mayJudge({ own, i, part, written: here[n] ?? '' })
        );
        if (judges) return 'judges';
      }
  }
  const isSaid = (own: Own) => [...own.says].every((i) => isAfterLook(own, i));
  if (!files.every(isSaid)) return 'judges';
  // One that nobody calls is there for something that is not seen.
  const isCalled = (name: string) =>
    files.some(({ code }) =>
      code.statements.some(
        ({ text }, i) =>
          bare(code.heads.get(i)?.name ?? '') !== name &&
          wordsOf(text).includes(name)
      )
    );
  if ([...giving.keys()].some((n) => !IS_TEXT_OF.test(n) && !isCalled(n)))
    return 'judges';
  return files.some(({ looks }) => looks.size > 0) ? 'looks' : 'shows';
}
