/**
 * What only looks whether there is an answer, in the languages that are not
 * parsed: `a == ""`, `assertNotNull(a)`, `expect(a).not_to be_empty`. It is told
 * by its words: all that stands with the answer asks for nothing but that. Read
 * with text patterns, where `_answer` stands for each answer. Pure.
 */
import { type Call, callsIn } from './language-expressions';
import { WANTS_NO_ERROR } from './language-forms';
import { split, type Syntax } from './language-statements';
import type { Lexed } from './lex';

/** Stands for what says no more about an answer, or is read by itself. */
export const OWN = '_own';
/** What a name or an expression holds of an answer: all of it, how long it is,
 * a part of it, or what an unknown function makes of it. */
export type Sign = '' | '.length' | '.member' | '.made';
export const isPart = (sign: Sign) => sign === '.member' || sign === '.made';

const setOf = (words: string) => new Set(words.split(' '));
/** Members that are the whole text of an answer, or the same in another form. */
const WHOLE = setOf(
  'text texts content contents output outputs message messages choice choices ' +
    'answer answers reply replies response responses result results body value ' +
    'values data candidate candidates parts completion completions generated ' +
    'actual got raw out string str s a first last get to as trim trimmed strip ' +
    'stripped head chomp squish lower upper case lowercase uppercase lowercased ' +
    'uppercased downcase upcase presence compact ref deref clone cloned owned into iter mut ' +
    'stream chars characters bytes unwrap or default await awaiter wait with index indexed ' +
    'enumerate enumerated entry entries set list json throw null else some'
);
/** Words that say nothing about what is wanted. */
const ASKS = setOf(
  'xct assert refute require expect ensure check verify validate must should ' +
    'wont is isnt are be been not non and an it that has have does contain ' +
    'contains include includes in kind instance instanceof of type typeof class optional ' +
    'exactly eq eql equal equals same ne new throw also which true false all ' +
    'every each both element item match matches any array space predicate later'
);
const NOTHING = setOf(
  'null nulls nil none empty nonempty blank white whitespace present defined exist ' +
    'exists completes truthy falsy falsey isset isnull notnull isempty notempty err failure'
);
/** The same where it is asked for them: `is_some`, `is_ok()`, `be_a String`. */
const SOME = setOf('some ok success string binary');
const ASKS_FOR = setOf(
  'is be a an kind instance instanceof type typeof matches'
);
/** Words about a length that is compared with nothing. */
const SIZES = setOf(
  'greater than more least at above operator len length size count byte bytesize'
);
const NO_SIZE = setOf('zero positive');
/** What the number of the answers is compared with, `_own` too. */
const COUNTS = setOf(
  'own passed failed filled right wrong correct good missing found cases questions ' +
    'prompts inputs queries total'
);
/** `assert.NotZero(t, a)` is one too: the text of no signs is zero in Go. */
const ABOUT_SIZE = /length|size|count|\blen\b|not\W*(?:be)?zero/i;
const AT_LEAST = /or_?equal|>=|<(?!=)|least/i;

/** Words about a pattern that any text fits. */
const PATTERNS = setOf(
  'regex regexp reg exp regular expression pattern preg matcher find compile ' +
    'options range new'
);

const PARTS = /\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+/gu;
const TOKEN =
  /(?:\br|@)?#?(["'`])(?:[*~]\s*)?\1#?|\[\s*\]|[\p{L}_][\p{L}\d_]*(?:[?!](?!=))?|\d+|\S/gu;
const wordsOf = (name: string) =>
  (name.match(PARTS) ?? []).map((w) => w.toLowerCase());
/** `orEmpty()`, `ifBlank { … }`, `nullToEmpty(a)`, `getOrNull()`: they give a
 * text. */
const GIVES_OTHER =
  /^(?:(?:or|if)[_A-Z]|(?:null|empty|blank)_?(?:to|if)|(?:get|first|last|single)_?or_?n)/i;

/** `String::new()` */
const NO_TEXT = /(?<![\w.])String(?:(?:::|\.)new)?\(\s*\)/g;
/** What a check says when it fails: `isNotBlank("…")`, `.as("…")` */
const REASON =
  /(?<=(?:null|nil|empty|blank|whitespace)\(\s*)(["'])[^"']*\1|\.\s?(?:as|describedAs|with\w*Message|because)\([^()]*\)/gi;

/** `HasValue`, `hasText(a)`, `answers.any?`, PHP: `assertNotFalse($a)` */
const HAS_ANY = /^(?:has_?(?:value|text)|any\??|assertNotFalse)$/i;
/** One value of an enum: `NONE`, `:none`, but not `:empty?` */
const IS_VALUE =
  /(?<![\w.])(?!NULL\b)\p{Lu}[\p{Lu}_]+\b|(?<![\w&:]):\w+\b(?!\?)/u;

/** `filled.length == answers.length`: no two texts have to be that. */
const AS_MANY = /(?:equal|[!=]==?|have_?(?:size|length|count))[^=]*_answer/i;
/** `filled.length < answers.length`: `some` stands for those that are there. */
const COUNTS_SOME =
  /\.\s?(?:some|compact)\b[\w.()]{0,99}?\.\s?(?:len|length|size|count)\b(?:\(\s*\))?\s*(?:[!=<>]=?|\)?\.\s?should)/i;

const HAS_IN = /contain|include|has|\bin\b/i;
const ANY_PATTERN = /["'`]\*/;

const IS_COUNT = /\.some\.(?:len|length|size|count)$/i;
/** `$answers[] = …` */
const IS_SET = /^(?:\[[\w\s$@-]*\])*\s*=(?![=~>])/;

/** Whether all words of a text only ask for something that is there. */
export function asksForSome(source: string): boolean {
  const text = source
    .replace(NO_TEXT, '""')
    .replace(WANTS_NO_ERROR, '""')
    .replace(REASON, '');
  const isSize = ABOUT_SIZE.test(text);
  if (!isSize && IS_VALUE.test(text)) return false;
  const words: string[] = [];
  for (const [token] of text.matchAll(TOKEN)) {
    if (/["'`]./.test(token))
      // `answer.contains(" ")` wants two words.
      words.push(token.includes('~') && HAS_IN.test(text) ? '~' : 'empty');
    else if (/^\d/.test(token)) {
      if (!isSize || !(token === '0' || (token === '1' && AT_LEAST.test(text))))
        return false;
      words.push('empty');
    } else if (/^[\p{L}_]/u.test(token)) {
      if (GIVES_OTHER.test(token)) return false;
      const name = token.replace(
        /^ThrowIf|(?<=Nil|Empty|Equal|Greater|Zero)f$/g,
        ''
      );
      words.push(...(HAS_ANY.test(name) ? ['present'] : wordsOf(name)));
    } else if (token.length > 1) words.push('empty');
    else if (!/[.,:;()[\]!?&=<>~]/.test(token)) return false;
  }
  const has = (some: ReadonlySet<string>) => words.some((w) => some.has(w));
  const known = [
    ASKS,
    WHOLE,
    NOTHING,
    SOME,
    ...(isSize ? [SIZES, NO_SIZE, COUNTS] : []),
    ...(ANY_PATTERN.test(text) ? [PATTERNS] : []),
  ];
  return (
    words.every((w) => known.some((some) => some.has(w))) &&
    (has(NOTHING) ||
      (isSize && (has(NO_SIZE) || has(COUNTS) || AS_MANY.test(text))) ||
      (has(SOME) && has(ASKS_FOR)))
  );
}

const CLASS =
  '(?:\\.|\\\\{1,2}[Sw]|\\\\{1,2}s(?=\\*)|\\[(?:\\^\\\\{1,2}s|\\\\{1,2}(?:s\\\\{1,2}S|S\\\\{1,2}s|w\\\\{1,2}W|W\\\\{1,2}w|d\\\\{1,2}D|D\\\\{1,2}d))\\])';
/** A pattern that any text fits, or only one without words: `\S`, `(?s).+`,
 * `^\s*$` */
const ANY = `(?:\\(\\?[a-z]{1,9}\\))?(?:\\^|\\\\{1,2}A)?\\(?(?:${CLASS}[*+]?\\??){1,3}\\)?(?:\\$|\\\\{1,2}[zZ])?`;
const IS_ANY = new RegExp(
  `^(?:([/~#%])${ANY}\\1[a-z]*|(?=.*[*+\\\\])${ANY}|strlen|is_string)$`
);
/** `^\S+$`: one word. In Java and Kotlin it is that without the signs too. */
const IS_WORD = /^[^.]*(?:\^|\\A)[^.]*[Sw][^.]*(?:\$|\\z)[^.]*$/;
const IS_WORD_IN_JAVA = /^[^.]*[Sw][*+][^.]*$/;
/** … but not where it is only looked for. */
const IS_FOUND = /\bfind\(|\bcontains(?:MatchIn)?\(/;
const MAX_LINE = 99;
/** The same where a pattern is no string: `/\S/`, `~r/.+/s` */
const ANY_LITERAL = new RegExp(
  `(?:~r|%r|#)?/${ANY}/#?[a-z]*|[~%]r(?:\\{${ANY}\\}|\\|${ANY}\\|)[a-z]*`,
  'g'
);
const marks = new WeakMap<Lexed, Lexed>();
/** A file where a pattern that any text fits reads `"*"`, and a blank text
 * `"~"`: the others are blank in the code. */
export function withAnyText({
  file,
  lexed,
}: {
  file: string;
  lexed: Lexed;
}): Lexed {
  const known = marks.get(lexed);
  if (known) return known;
  const isJava = /\.(?:java|kts?)$/.test(file);
  const lineAt = (at: number, end: number) =>
    lexed.code.slice(at - MAX_LINE, at).replace(/^[\s\S]*\n/, '') +
    lexed.code.slice(end, end + MAX_LINE).replace(/\n[\s\S]*$/, '');
  const isWord = (text: string) => IS_WORD.test(text);
  let code = '';
  const strings = lexed.strings.filter(({ at, end }) => {
    const text = lexed.uncommented.slice(at, end);
    const isAny =
      IS_ANY.test(text) &&
      !isWord(text) &&
      !(
        isJava &&
        IS_WORD_IN_JAVA.test(text) &&
        !IS_FOUND.test(lineAt(at, end))
      );
    const sign = /^(?:[ \t]|\\[nrt])+$/.test(text) ? '~' : isAny ? '*' : '';
    if (sign) code += lexed.code.slice(code.length, at) + sign.padEnd(end - at);
    return !sign;
  });
  code += lexed.code.slice(code.length);
  if (/\.(?:rb|exs?|swift)$/.test(file))
    code = code.replace(ANY_LITERAL, (all) =>
      isWord(all) ? all : `"*"${' '.repeat(all.length - 3)}`
    );
  const read = code === lexed.code ? lexed : { ...lexed, code, strings };
  marks.set(lexed, read);
  return read;
}

/** The members and the calls without arguments behind an answer. */
const PATH = '(?:[?!](?![=?:])|\\s?\\.\\s?\\w+|\\[[\\w\\s$@-]*\\]|\\(\\s*\\))*';
const PATHS = new RegExp(
  `\\b_answer\\b(${PATH})(\\[|\\s*(?:[({]|do\\b))?`,
  'g'
);
const SIZE =
  /^(?:len|length|size|count|strlen|mb_strlen|(?:byte|map)_?size|RuneCount\w*)$/i;
export const isSize = (name: string) => SIZE.test(name);
/** `text`, `getText`, `trim` */
export const isWhole = (name: string) =>
  wordsOf(name).every((w) => WHOLE.has(w));
/** `WANTED - answer.split(",")` */
const TAKES_FROM = /\w\)?\s[-&|*/%]\s_answer\b|\b_answer\b\S{0,99}\s[-&|*/%]\s/;
export function signOf(text: string): Sign {
  if (TAKES_FROM.test(text)) return '.member';
  let sign: Sign = '';
  for (const [, path, call] of text.matchAll(PATHS)) {
    const names = [...path.matchAll(/\.\s?(\w+)/g)].map((m) => m[1]);
    // `a.map {}`: what a call with more in it gives is told where it is read.
    if (call === '[') return '.member';
    if (names.includes('made')) return '.made';
    if (call) names.pop();
    const last = names.at(-1) ?? '';
    if (isSize(last)) names.pop();
    if (!names.every(isWhole)) return '.member';
    if (isSize(last)) sign = '.length';
  }
  return sign;
}
/** An answer and nothing else: `actual: await _answer.text`, `() => _answer` */
const SUBJECT = new RegExp(
  `^(?:\\w+:\\s)?(?:\\(\\)\\s?[-=]>)?[&*$@(\\s]*(?:(?:await|try[?!]?)\\s+)*_answer\\b${PATH}[\\s)]*$`
);
const isSubject = (text: string) => SUBJECT.test(text) && !isPart(signOf(text));

/** `expect(a).not_to be_nil`, `assertThat(a).isNotNull()` */
const OPENS = /^(?:expect(?:_?that)?|assert_?that|that|value|_)$/i;
/** `assertThat(answers).allSatisfy(…)`, `answers.Should().OnlyContain(…)`: what
 * is said of each is read by itself. */
const OPENS_EACH =
  /(?:(?<![\w.])(?:[\w.]+\.)?(?:assertThat|expectThat|that)\(\s*(_answer\b[\w.]*)\s*\)|\b(_answer\b[\w.]{0,99}?)\.Should\(\))(?=\s*\.\s?\w+\((?:\w+|\(\w+\))\s*[-=]>)/g;
/** `assertNotNull(a)`, `is_nil(a)`, `assertNotEquals("", a)`,
 * `expect(a, isNotEmpty)`, `assertGreaterThan(0, a.length)` */
export function looksBy({
  name,
  path,
  type,
  args,
}: Pick<Call, 'name' | 'path' | 'type'> & {
  args: readonly string[];
}): boolean {
  const own = args.find(isSubject);
  if (own === undefined || /^(?:some|none|any|all)\??$/i.test(name))
    return false;
  if (args.some((arg) => isSubject(arg) && IS_COUNT.test(arg))) return true;
  // `regexp.MustCompile("\\S").MatchString(a)`
  if (ANY_PATTERN.test(path) && asksForSome(path)) return true;
  // `assertGreaterThan(0, a.length)`
  const size = signOf(own) === '.length' ? 'length' : '';
  const others = args.filter((_, n) => n !== args.indexOf(own));
  return ['', type, ...others].some((other) =>
    asksForSome(`${name} ${size} ${other}`)
  );
}
/** One that is given by its name: `&:empty?`, `String::isBlank`, `&is_nil/1` */
export const looksByName = (arg: string): boolean =>
  /^[&\\]?:?(?:[\w$]+(?:::|\.)|\.)*\w+\??(?:\/1)?$/.test(arg) &&
  asksForSome(`is ${/(\w+)\??(?:\/1)?$/.exec(arg)?.[1] ?? ''}`);

/** Longest text behind an answer that is looked at. */
const MAX_REST = 300;
const ENDS =
  /&&|\|[|>]|\?[?:]|[-=]>|\s[?:]\s|\s(?:if|unless|do|then|else|where|when|end)\b/y;
/** The same where `and` and `or` stand between conditions. */
const ENDS_ELSEWHERE = new RegExp(`${ENDS.source}|\\s(?:and|or)\\s`, 'y');
/** All that an expression may end at, or go around. */
const SIGN = /[()[\];,{}&|?\-=\s]/g;
/** Where the expression ends that goes on at `from`. */
function endOf(text: string, from: number, syntax: Syntax): number {
  // C#: `a is null or ""`
  const ends = syntax === 'csharp' ? ENDS : ENDS_ELSEWHERE;
  let depth = 0;
  for (const m of text.slice(from, from + MAX_REST).matchAll(SIGN)) {
    const i = from + m.index;
    if ('(['.includes(m[0])) depth++;
    else if (')]'.includes(m[0]) && --depth < 0) return i;
    if (depth > 0) continue;
    if (';,{}'.includes(m[0])) return i;
    ends.lastIndex = i;
    if (ends.test(text)) return i;
  }
  return text.length > from + MAX_REST ? from : text.length;
}

const NONE = `(?:null|nil|None|""|''|"~\\s*"|'~\\s*')`;
const LENGTH = `\\s?\\.\\s?(?:len|length|size|count|byte_?size)\\b(?:\\(\\s*\\))?`;
/** `choices[0]` */
const INDEX = /(?<=^|[\w)\]])\[[\w\s$@-]*\]/g;
/** `0 < a.length`, `passed < answers.size()` */
const TURNED = new RegExp(
  `(?<![\\w.])(\\w{1,99}(?:\\.\\w{1,99}(?:\\(\\s*\\))?)?)\\s*([!=]==?|[<>]=?)\\s*(_answer\\b[\\w.]{0,99}?${LENGTH})(?![\\w.])`,
  'gi'
);
const TURN: Record<string, string> = { '<': '>', '>': '<' };
const FORMS: readonly (readonly [RegExp, string])[] = [
  // C#: `a is not { Length: > 0 }`
  [/\bis\s+(?:not\s+)?\{\s*(?:Length:\s*(?:>\s*0|>=\s*1|0)\s*)?\}/g, 'is null'],
  // `(a ?? "").isEmpty`
  [
    new RegExp(
      `(_answer\\b${PATH})\\s*(?:\\?\\?|\\?:|\\|\\|)\\s*(?:""|'')`,
      'g'
    ),
    '$1',
  ],
  [
    new RegExp(
      `(?<=(?:^|[^\\w)\\]>\\s]|\\b(?:if|unless|return|assert|not|and|or))\\s?)\\(\\s*(_answer\\b${PATH})\\s*\\)(?=\\s?\\.)`,
      'g'
    ),
    '$1',
  ],
  // Swift: `#expect(throws: Never.self) { ask(q) }`
  [
    new RegExp(
      `#expect\\(throws:[^()]*\\)\\s*\\(\\s*(_answer\\b${PATH})\\s*\\)`,
      'g'
    ),
    '$1 == null',
  ],
  // Elixir: `a |> Kernel.!=("")`
  [/\|>\s*Kernel\.([!=]=)\(([^()]*)\)/g, '$1 $2'],
  // `null != a`, `"" in answers`
  [
    new RegExp(
      `${NONE}\\s*(?:[!=]==?|(?:\\bnot\\s+)?\\bin\\b)\\s*(_answer\\b${PATH})`,
      'g'
    ),
    '$1 == null',
  ],
];
/** What stops when there is no answer: `a ?: throw …`, `a || raise "…"` */
const STOPS =
  '\\s*\\(?\\s*(?:throw|raise|abort|error|exit\\w*|die|fail\\w*|flunk|panic|return|fatalError|System\\.halt|next|continue|break)\\b';
const orStops = (signs: string) =>
  new RegExp(`(_answer\\b${PATH})\\s*(?:${signs})${STOPS}`);
const OR_STOPS = orStops('\\?:|\\?\\?');
/** Here a text counts as true. */
const HAS_TRUTH = /^(?:ruby|php|elixir)$/;
const OR_ENDS = orStops('\\?:|\\?\\?|\\|\\||\\bor\\b');
/** `raise "…" unless a`, `if (!$a)`, `assert a` */
const IF_ANY = new RegExp(
  `(?<=(?:\\b(?:if|unless|elsif|while|until|not|assert|refute)\\b|(?<!\\w)!|&&|\\|\\|)\\s{0,3}\\(?\\s{0,3})_answer\\b(${PATH})(?=\\s*(?:$|[),]|\\{\\}|(?:do|then)\\b|&&|\\|\\||\\?\\s))`,
  'g'
);
/** `exit($a ? 0 : 1)` */
const CHOOSES = new RegExp(
  `(?<=\\(\\s{0,3})_answer\\b(${PATH})(?=\\s\\?\\s)`,
  'g'
);

const ASSERTS = /^((?:assert|refute)\w*)\s+(?![=(])([\s\S]*)$/;

/** `.to_f`, `.toDouble()`, ` as f64` */
const AS_NUMBER =
  '(?:\\s?\\.\\s?to_?(?:f|d|r|double|float|decimal)\\b(?:\\(\\s*\\))?|\\sas\\sf\\d\\d)';
/** `passed / answers.size`: that says nothing of an answer. */
const PER_ANSWER = new RegExp(
  `\\s{0,9}/\\s{0,9}_answer\\b[\\w.]{0,99}?${LENGTH}${AS_NUMBER}?`,
  'gi'
);
/** … but `question.length / answer.length` does, and `seconds / a.length`. */
const IS_OTHER_SIZE =
  /(?:(?<!\b_answer[\w.]{0,99})\.(?:len|length|size|count)\b(?:\(\s*\))?|\b(?:len|length|size|count|strlen)\((?!\s*_)[^()]*\)|(?:time|elapsed|seconds|duration|millis|cost|price|tokens)(?:\(\s*\))?)\){0,9}$/i;
/** `100.0 * filled.size` */
const TIMES = /(?<![\w.])\d[\d._]{0,20}\s*\*\s*(?=_answer\b)/g;
const TO_NUMBER = new RegExp(
  `(\\b_answer\\b[\\w.]{0,99}?${LENGTH})${AS_NUMBER}`,
  'gi'
);
/** `filled.size * 100 / total` */
const OF_TOTAL = new RegExp(
  `(\\b_answer(?:\\.\\w+){0,9}?\\.some\\b[\\w.]{0,99}?${LENGTH})(?:\\s?[*/]\\s?[\\w.]{1,99}(?:\\(\\s*\\))?(?![\\w.(])){1,2}`,
  'gi'
);
/** A text where a rate of answers reads as their number: that says the same of
 * each of them. */
export const withoutRates = (text: string): string =>
  text
    .replace(/\.fdiv\(([^()]*)\)/g, ' / $1')
    .replace(PER_ANSWER, (all, at: number, whole: string) =>
      IS_OTHER_SIZE.test(whole.slice(Math.max(0, at - 99), at)) ? all : ''
    )
    .replace(TIMES, '')
    .replace(TO_NUMBER, '$1')
    .replace(OF_TOTAL, '$1');

/** The same statements are read again in each round. */
const done = new Map<string, string>();
/** A text without what only looks whether there is an answer: `_own` stands
 * there. An answer that goes on behind it stays. */
export function withoutLooks(source: string, syntax: Syntax): string {
  const key = `${syntax} ${source}`;
  const known = done.get(key);
  if (known !== undefined) return known;
  if (done.size > 1_000) done.clear();
  const text = readWithoutLooks(source, syntax);
  done.set(key, text);
  return text;
}
function readWithoutLooks(source: string, syntax: Syntax): string {
  let text = source.replace(OPENS_EACH, '$1$2');

  for (const [form, by] of FORMS) text = text.replace(form, by);
  text = text.replace(
    TURNED,
    (_, other: string, sign: string, size: string) =>
      `${size} ${sign.replace(/^[<>]/, (c) => TURN[c])} ${other}`
  );
  const stop = (HAS_TRUTH.test(syntax) ? OR_ENDS : OR_STOPS).exec(text);
  if (stop && signOf(stop[1]) === '') {
    const end = endOf(text, stop.index + stop[0].length, syntax);
    text = text.slice(0, stop.index) + stop[1] + text.slice(end);
  }
  for (const { index } of [...text.matchAll(/\b_answer\b/g)].reverse()) {
    const from = index + '_answer'.length;
    if (IS_SET.test(text.slice(from, from + 99))) continue;
    const end = endOf(text, from, syntax);
    const rest = text.slice(from, end).replace(INDEX, '');
    if (COUNTS_SOME.test(rest) || asksForSome(rest))
      text = text.slice(0, index) + OWN + text.slice(end);
  }
  if (HAS_TRUTH.test(syntax))
    for (const form of [IF_ANY, CHOOSES])
      text = text.replace(form, (all, path) =>
        signOf(`_answer${path}`) === '' ? OWN : all
      );
  // `refute_nil a`, `assert_equal "", a`
  const bare = HAS_TRUTH.test(syntax) && ASSERTS.exec(text);
  if (
    bare &&
    looksBy({ name: bare[1], path: '', type: '', args: split(bare[2]) })
  )
    return OWN;
  for (const c of callsIn(text)) {
    const [given] = split(c.args);
    if (!OPENS.test(c.name) || !isSubject(given)) continue;
    const end = endOf(text, c.close + 1, syntax);
    const size = signOf(given) === '.length' ? 'length' : '';
    if (
      !IS_COUNT.test(given) &&
      !asksForSome(size + text.slice(c.close + 1, end))
    )
      continue;
    return text.slice(0, c.from) + OWN + text.slice(end);
  }
  return text;
}

/** A name of its own in Scala: `answer` in `assert(answer.nonEmpty)`. */
const NAME =
  /(^\s*|[(!]\s*|&&\s*|\|\|\s*|=>\s*|\s=\s+)(?!(?:_own|assert|require|if|while|val|var|not|be|empty|null|defined)\b)[\p{L}_]\w*(?![\w(]|\s*\()/gu;
/** `Option(answer).isDefined`, `all(answers) should not be empty` */
const AROUND = /\b(?:Option|all|every|clue)\((\w{1,99})\)/g;
/** `answers.forall(_own)`, `answers.count(_own)`, `answers.filter(_own)` */
const OF_EACH =
  /(_answer[\w.]{0,99})\.(forall|exists|count|filter|filterNot)\(\s*!?_own\s*\)/g;
const ASSERTS_OWN =
  /\b(?:assert|require|expect)\w*\s*\((?:\s*!?\s*_own\s*(?:&&|\|\|)?){1,9}(?:,[^()]*)?\)|_own\s+(?:should|must)\w*\s+(?:be\b)?[\s(]*(?:true|false)\b/g;
/** `val ok = _own` */
const SETS = /^\s*va[lr]\s+(\w+)[^=]*=\s*(!?\s*_own\s*$)?/;
/** The same for a file whose statements are not read: each of its names may hold
 * an answer. */
export function linesWithoutLooks(body: string): string {
  const looking = new Set<string>();
  return body
    .split('\n')
    .map((line) => {
      const own = line
        .replace(/(?<![\w.])\w+/g, (word) => (looking.has(word) ? OWN : word))
        .replace(AROUND, '$1')
        .replace(NAME, '$1_answer');
      const rest = withoutLooks(withoutRates(own), 'kotlin').replace(
        OF_EACH,
        (_, answers: string, name: string) =>
          ({ count: `${answers}.length`, filter: answers, filterNot: answers })[
            name
          ] ?? OWN
      );
      const call = callsIn(rest).find((c) =>
        looksBy({ ...c, args: split(c.args) })
      );
      const more = call
        ? rest.slice(0, call.from) + OWN + rest.slice(call.close + 1)
        : withoutLooks(rest, 'kotlin');
      const [, name, looks] = SETS.exec(more) ?? [];
      if (looks) looking.add(name);
      else looking.delete(name);
      return more.includes(OWN) ? more.replace(ASSERTS_OWN, '') : line;
    })
    .join('\n');
}
