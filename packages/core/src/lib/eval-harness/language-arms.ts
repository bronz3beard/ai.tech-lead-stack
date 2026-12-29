/**
 * The forms that a `switch`, a `match` or a `when` takes an answer apart by, in
 * the languages that are not parsed: whether they want one certain answer, or
 * say no more than whether there is one. Read with text patterns. Pure.
 */
import { childrenOf } from './language-expressions';
import { type Code, closing, split, type Syntax } from './language-statements';

export const TAKES_APART =
  /^(?:[\w$][^=(]*=\s*|return\s+)?(?:case|match|switch|when)\b(?!\?)|\bswitch\s*(?:\{\}|$)/;
const IS_NOTHING = /^\W*(?:case\s+|is\s+)?(?:null|nil|None|\.none)\W*$/;
/** Ruby: `when "a" then …` */
const ONE_LINE = /^(?:(?:when|in)\s.*?\sthen|else)\s/;
/** Elixir: `wrong = for q <- all, a = ask(q), a != "b", do: q` */
const CLAUSES = /^((?:[\s\S]*?[\s(=])?)(for|with)\s+/;
const GUARD = /^([\s\S]*?)(?:\swhen\s([\s\S]*?))?\s<-\s/;
/** Their forms are conditions: `switch { case a == "": … }`. */
const HAS_NO_SUBJECT =
  /(?:^|[=(,]\s?|\breturn\s)(?:switch|when|match)\s*(?:\(\s*true\s*\)\s*)?\{\}$/;
/** A form that wants one certain answer: a written text, a number, a pinned name
 * or one value of an enum, `Label::Refund`, `.refund`, `REFUND`, `:refund`. */
const WANTS_TEXT = /["'`~]|(?<!\w)\d|\^\w/;
const VALUES =
  /(?:::|\.|(?<![\w:]):)\s?(\w+)|(?<![\w.:])(\p{Lu}\w*)(?!\w|\s*(?:\{|\.|::|\())/gu;
/** Every answer has one of these. */
const IS_PLAIN =
  /^(?:some|ok|just|value|text|string|success\w*|none|nil|null|nothing)$/i;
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
  /^(?:(?:else\s+)?(?:if|guard|while)\s+(?:case|let)\b|let\b(?=[\s\S]*\belse\b)|assert\b|(?=[{%[:"^]))((?:[^=]|=>)*[^=!<>])=(?![=~>])\s*(?:(?:try[?!]?|await)\s+)*_answer/;
/** Statement `i` is what is done for one form of an answer. */
export const isArm = ({ statements }: Code, i: number) =>
  TAKES_APART.test(statements[statements[i].parent]?.text ?? '');

/** The clauses of a `for` or a `with`, one by one, and last what it gives. */
function clausesOf(text: string): string[] | null {
  const [all, before, word] = CLAUSES.exec(text) ?? [];
  if (all === undefined || !text.includes('<-', all.length)) return null;
  // `length(for … )`
  const end = before.endsWith('(')
    ? closing(text, before.length - 1)
    : text.length;
  const clauses = split(text.slice(all.length, end).replace(/\s+do$/, ''));
  const isGiven = (clause: string) => clause.startsWith('do:');
  const given = clauses.find(isGiven)?.slice(3) ?? ' _';
  return [
    ...clauses.flatMap((clause) => {
      if (isGiven(clause)) return [];
      if (word === 'for')
        return clause.includes('<-') ? [`for ${clause}`] : [clause];
      const guard = GUARD.exec(clause)?.[2] ?? '';
      return [clause.replace(GUARD, '$1 = '), guard];
    }),
    before + given.trim() + text.slice(end),
  ];
}

/** Dart: `[for (final a in _answer) if (a == "") a]`, C#: `from a in _answer let
 * b = _answer where b == ""` */
const INNER_LOOP =
  /(?<!^)\b(?:for\s*\(\s*(?:final|var)\s+(?:\w+\s+)?|from\s+)(\w+)\s+in\s(?=[^,;]*?\b_answer\b)|\blet\s+(\w+)\s*=\s*(?:await\s+)?(?=_answer\b)|(?<!^)\bfor\s*\([^();]*;[^();]*;[^()]*\)/g;
/** A statement without the loops in it, and their names for an answer. */
export function withoutLoops(source: string, syntax: Syntax) {
  const names: string[] = [];
  if (!/^(?:dart|csharp)$/.test(syntax)) return { text: source, names };
  const text = source.replace(INNER_LOOP, (_, one?: string, other?: string) => {
    names.push(...[one ?? other ?? []].flat());
    return ' ';
  });
  return { text, names };
}

const blockOf = ({ statements, text }: Code, i: number) =>
  text.slice(statements[i + 1]?.at, statements[i].end);
/** The head of a loop or a condition and what it runs on the same line, or
 * the way of one form. */
export function partsOf(code: Code, i: number, text: string): string[] {
  const { syntax } = code;
  const { parent } = code.statements[i];
  const head = /^(?:else\s+)?(?:if|for|foreach|while)\s*(?=\()/.exec(text);
  if (head && /^(?:java|kotlin|csharp|php|dart)$/.test(syntax)) {
    const end = closing(text, head[0].length) + 1;
    return [text.slice(0, end), text.slice(end).trim()];
  }
  const clauses = syntax === 'elixir' && clausesOf(text);
  if (clauses) return clauses;
  const [start = ''] = (syntax === 'ruby' && ONE_LINE.exec(text)) || [];
  if (start) return [start, text.slice(start.length)];
  if (!isArm(code, i)) return [text];
  const [form, guard = ''] = (/^(?:case|default)\b(?![^:]*[=-]>)/.test(text)
    ? /^[\s\S]*?(\bwhere\b[\s\S]*?)?:(?![\w:])\s*/
    : /^[\s\S]*?(\b(?:if|when)\b[\s\S]*?)?[=-]>\s*/
  ).exec(text) ?? [''];
  const isBare = HAS_NO_SUBJECT.test(code.statements[parent].text);
  return [isBare ? form : guard, text.slice(form.length)];
}

/** The forms of statement `i`, or null when they say more than whether there is
 * an answer: `when /Paris/`. */
export function formsOf(code: Code, i: number): string[] | null {
  const { statements, syntax } = code;
  const forms = childrenOf(statements, i)
    .map(
      (n) => /^[\s\S]*?(?=[=-]>|:(?![\w:]))/.exec(statements[n].text)?.[0] ?? ''
    )
    .map((form) => form.replace(/(["'])\1|\[\s*\]/g, 'null'))
    .filter((form) => !IS_FAILURE.test(form));
  if (syntax === 'ruby') {
    for (let n = i + 1; n < statements.length; n = statements[n].last + 1) {
      const form = /^(?:else\b|(?:when\s+|(in)\s+)(.*?)(?:\s+then\b.*)?$)/.exec(
        statements[n].text.replace(/(["'])\1/g, 'null')
      );
      if (!form) break;
      // `when wanted`
      if (form[2] && !form[1] && !/^[\p{Lu}n][\w:, ]*$/u.test(form[2]))
        return null;
      if (form[2]) forms.push(...split(form[2]));
    }
    if (forms.length === 0 || forms.some(wantsOne)) return null;
  }
  const isCertain =
    forms.some((form) => WANTS_TEXT.test(form)) ||
    (forms.some(wantsOne) && ACTS.test(blockOf(code, i)));
  return isCertain ? null : forms;
}
export const isNothing = (form: string) => IS_NOTHING.test(form);
/** `guard case .refund = answer`, with the answer as `_answer`. */
export function mustBeOne(text: string): boolean {
  const form = MUST_BE.exec(text)?.[1];
  return !!form && wantsOne(form.replace(/_answer[\w.]*/g, ''));
}
