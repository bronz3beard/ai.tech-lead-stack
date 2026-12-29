/**
 * What a line of a Python eval does with the answer in it: it compares it, or
 * gives it to a call that may judge it, that writes it, or that only holds or
 * shows it. Pure.
 */
const COMPARES =
  /(?<![.\w])(?:assert|raise|not|is)\b|[=!<>]=|(?<![-=<])[<>](?![<>])|(?<!&)&(?!&)/;
/** `for a in b` compares nothing. */
const FOR_OR_IN = /(?<![.\w])(?:for|in)\b/g;
/** `answer.startswith("Paris")` */
const ASKS_IT =
  /\.\s{0,9}(?:startswith|endswith|count|r?find|r?index|search|match|fullmatch|eq|equals|is(?:digit|alpha|alnum|numeric|decimal|upper|lower|subset|superset|disjoint))\s{0,9}\(/;
/** `answer[:80] + "…" if len(answer) > 80 else answer` */
const CUTS = /\[\s{0,9}0?\s{0,9}:\s{0,9}[\w-]/;
const LENGTH = /\blen\(\s{0,9}[\w.]{0,200}\s{0,9}\)\s{0,9}[<>]=?\s{0,9}\w+/g;
/** `if len(answers) % 10 == 0:` */
const EACH = /^[\s)]*%/;
/** Whether there is an answer at all. */
const IS_THERE =
  /(?<![.\w])not\b(?=\s{1,9}[\w.]{0,200}\s{0,9}(?::|$|and\b|or\b|else\b))|\bis\s{1,9}(?:not\s{1,9})?None\b|[!=]=\s{0,9}(?:""|'')/g;
/** What a line under such a question may do without judging. */
const GOES_ON = /^\s*(?:continue|pass|break|print\b|return\s*$|\w+\s*=(?!=))/;

export function compares(text: string): boolean {
  let loops = 0;
  for (const [word] of text.matchAll(FOR_OR_IN))
    if (word === 'for') loops++;
    else if (loops-- === 0) return true;
  return COMPARES.test(text);
}

/** Whether a line says something about the answer that stands in it. */
export function saysSomething({
  word,
  before,
  own,
  after,
  isLength,
  next,
}: {
  /** `if` of `if a:` */
  word: string;
  /** The answer, and what stands around it (`around`). */
  before: string;
  own: string;
  after: string;
  /** Whether it stands for its length: `len(answer)`. */
  isLength: boolean;
  /** The line below. */
  next: string;
}): boolean {
  if (ASKS_IT.test(after) || word === 'match') return true;
  if (isLength && EACH.test(after)) return false;
  let said = `${before}${after}`;
  const isAsked = /^(?:if|elif|while)$/.test(word);
  if (CUTS.test(`${before}${own}${after}`) || (isAsked && CUTS.test(next))) {
    if (isLength) return false;
    said = said.replace(LENGTH, ' ');
  }
  if (isAsked ? GOES_ON.test(next) : /\bif\b/.test(said))
    said = said.replace(IS_THERE, ' ');
  return compares(said);
}

/** They hold a value, give it on, or show it, and say nothing about it. Any
 * other function of a package may judge: `fuzz.ratio(answer, want)`. */
const HOLDS = new RegExp(
  `^(?:${[
    'str repr ascii len list dict set tuple frozenset sorted reversed enumerate zip map filter iter next groupby type id bool sum min max any all round format vars dir',
    'append extend insert appendleft add add_row add_column add_section update assign setdefault put put_nowait get pop items keys values copy',
    'join strip lstrip rstrip lower upper title capitalize casefold replace split rsplit splitlines partition rpartition encode decode ljust rjust center zfill expandtabs removeprefix removesuffix translate',
    'sub subn compile escape findall finditer',
    'run submit starmap imap apply apply_async run_until_complete run_sync create_task ensure_future gather as_completed Thread Process delayed partial Fire tqdm track',
    'print print_json pprint pp pformat echo secho log info debug warn warning error critical exception success display show rule stdout stderr',
    'Table Panel Markdown Text Syntax Columns PrettyTable tabulate DataFrame Series SimpleNamespace fill wrap shorten dedent indent colored style',
  ]
    .join(' ')
    .replaceAll(' ', '|')})$`
);
/** Parts of Python itself that do no more. */
const PLAIN_MODULE =
  /^(?:asyncio|anyio|trio|concurrent|futures|functools|itertools|json|textwrap|pprint|logging|logger|log|time|datetime|collections|dataclasses|copy|os|sys|pathlib|io|html|string|random|uuid|base64|threading|contextlib|shutil|traceback|typing|types)$/;
const ENDS = /^(?:_?exit|quit|abort|SystemExit)$/;
/** They keep it for later. */
const WRITES =
  /^(?:dump|dump_all|write|write_text|write_bytes|writelines|writerows?|to_(?:csv|json|excel|parquet|markdown)|save)$/;
/** A call says so when it checks what it gets, also when nothing looks at what it
 * gives: `assert_test(case)`, `metric.measure(case)`. */
const SAYS_SO =
  /assert|expect|check|verif|valid|eval|judg|scor|grad|metric|measur|test|compar|match/i;
/** With one of these the function that it gets is run. */
const INVOKES = /^(?:invoke|call)$/;

/** What a call to no function here does with an answer, or with the function
 * that gives it. One whose result nothing looks at (`dropped`, with the code
 * before its bracket) may only keep it: `db.execute("insert …", (q, answer))`. */
export function doneBy(
  name: string,
  { isFunction, dropped }: { isFunction?: boolean; dropped?: string } = {}
): 'judges' | 'writes' | 'holds' {
  const [root, ...chain] = name.split('.');
  const last = chain.at(-1) ?? root;
  if (ENDS.test(last)) return 'judges';
  if (WRITES.test(last))
    return /^std(?:out|err)$/.test(chain.at(-2) ?? '') ? 'holds' : 'writes';
  const isHeld =
    HOLDS.test(last) ||
    PLAIN_MODULE.test(root) ||
    (INVOKES.test(last) && isFunction);
  const isKept = dropped !== undefined && !SAYS_SO.test(name + dropped);
  return isHeld || isKept ? 'holds' : 'judges';
}
