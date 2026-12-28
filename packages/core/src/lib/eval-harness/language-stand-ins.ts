/**
 * Whether an eval hands the code of the product an object of its own, in the
 * languages that are not parsed. Of its own cases it hands over what is in
 * them, so an object of a type that is declared beside the eval stands in for
 * something: for the model, as far as can be told. Its name need not say so.
 * Read with text patterns. Pure.
 */
import { PATH, type Unit } from './language-links';
import { outerNamesOf, TYPES } from './language-near';
import { closing, split } from './language-statements';

/** What is in brackets is not longer. */
const MAX_TEXT = 4_000;
/** More of them no person wrote. */
const MAX_USES = 3_000;
const MAX_NAMES = 200;
/** An object of a class without a name; Java: `new Client() { … }`. */
const NAMELESS =
  /\bnew\s+class\b|\bobject\s*:|\bnew\s+[\w.<>]+\s*\((?:[^()]|\([^()]*\))*\)\s*\{\s*(?:@|public\b)/;
/** They put something in the place of what the product looks up. */
const PUTS = /\b(?:put_env|instance|bind|singleton|swap)(?=\s*\()/g;
/** Words that name nothing. */
const IS_WORD =
  /^(?:new|await|async|try|const|true|false|nil|null|None|default|do|self|this)$/;
/** `Ask(ctx, "Hello")`, `Ask(t.Context(), "Hello")` */
const IS_CONTEXT = /^(?:ctx|context|t)$/;
/** What makes an object of the type before it. */
const MAKES = /^(?:new|default|INSTANCE|shared)$/;
/** `asker`, `this.asker` and `@asker`, but not `other.asker`. */
const own = (name: string) =>
  `\\b${name}\\b(?<=(?<![\\w.])(?:(?:this|self|\\$this)\\.|[@$]{1,2})?${name})`;
/** A word or a type stands before the name of a function that is declared. */
const declared = (name: string) =>
  `(?<=[\\w>\\]?)]\\s(?:self\\.)?${name})(?<!\\b(?:return|new|await|yield|throw|if|else|while|in|not|and|or|case|match|guard|switch|try|when)\\s(?:self\\.)?${name})`;
/** Where the bracket at `from` closes, as far as one can be. */
const closed = (body: string, from: number) =>
  from + closing(body.slice(from, from + MAX_TEXT), 0);
/** The text of a value, from its start to the end of its statement. */
function valueAt(body: string, from: number): string {
  let end = from;
  const isLoop = /^\s*range\b/.test(body.slice(from, from + 9));
  for (const last = Math.min(body.length, from + MAX_TEXT); end < last; end++) {
    // What runs in the loop is no part of the value: `range cases {`.
    if (isLoop && body.startsWith(' {', end)) break;
    if ('([{'.includes(body[end])) end = closed(body, end);
    else if (';)]},'.includes(body[end])) break;
    else if (body[end] === '\n' && !/^\s*[.?]/.test(body.slice(end, end + 99)))
      break;
  }
  return body.slice(from, end + 1);
}
const argumentsAt = (body: string, open: number) =>
  split(body.slice(open + 1, closed(body, open)));
/** What the function gives back whose name ends at `from`. */
function resultsAt(body: string, from: number): string[] {
  const head = body[from] === '(' ? closed(body, from) + 1 : from;
  const sign = /\{|=>?|,?\s*\bdo:?|\n/.exec(body.slice(head, head + 300));
  if (!sign) return [];
  const start = head + sign.index + sign[0].length;
  if (/=|:/.test(sign[0])) return [valueAt(body, start)];
  const line = body.slice(body.lastIndexOf('\n', from) + 1, from);
  const end =
    sign[0] === '{'
      ? closed(body, start - 1)
      : body.indexOf(`\n${/^[ \t]*/.exec(line)![0]}end`, start - 1);
  const own = body.slice(start, Math.max(start, end)).slice(0, MAX_TEXT);
  const back = [...own.matchAll(/\breturn\b/g)];
  return back.length > 0
    ? back.map((m) => valueAt(own, m.index + m[0].length))
    : [own];
}
/** What stands behind a name of the product: the arguments of each call in
 * `Asker(client).ask(q)` and `planner.Planner{Client: c}`, or `asker.client = c`. */
function givenTo({ file, language, body }: Unit, from: number): string[] {
  const out: string[] = [];
  const hasFields = /^(?:go|rust|dotnet)$/.test(language);
  for (let i = from; ;) {
    const rest = body.slice(i, i + 200);
    const member = /^\s*[?!]*\.\s*\w+[?!]?|^\)/.exec(rest);
    const open = /^\s*[?!]*(?:<[^<>()]*>)?\s*(?=[({[])/.exec(rest)?.[0];
    if (member) i += member[0].length;
    else if (open !== undefined && (hasFields || rest[open.length] !== '{')) {
      const end = closed(body, i + open.length);
      out.push(body.slice(i + open.length + 1, end));
      i = end + 1;
    } else {
      const set = /^\s*=(?![=>~])/.exec(rest);
      if (set) out.push(valueAt(body, i + set[0].length));
      // `Replier.new client: canned`
      else if (/\.(?:rb|exs?)$/.test(file) && /^[ \t]+[\w:&%@]/.test(rest))
        out.push(/^(?:.*,\s*\n)*.*/.exec(body.slice(i, i + MAX_TEXT))![0]);
      return out;
    }
  }
}
/** `->(q) { "Paris" }`, `func(q string) string { return "Paris" }`: a function
 * that gives back a written text, and does not only show or read something. */
const LAMBDA =
  /^(?:async\s+|static\s+|move\s+)*(?:func\b|function\b|fn\b|lambda\b|proc\b|->|\|[^|]*\||(?:\([^()]*\)|\w+)\s*[=-]>|\([^()]*\)\s*(?:async\s*)?(?:=>|\{))/;
/** Elsewhere a value in braces is a map: `{ role: "user", content: q }`. */
const HAS_BARE_BLOCKS = /\.(?:kts?|swift)$/;
const DOES_MORE = /print|puts|write|echo|log|read|open|env|fetch/i;
const saysText = (text: string) => /["'`]/.test(text) && !DOES_MORE.test(text);
/** What a test or an eval hands to the code of the product: an object of its
 * own, only what is written in it, or something else. */
export type Handed = 'its own' | 'written' | 'other';
export function whatIsHanded({
  units,
  through,
  isBeside,
}: {
  /** The eval, then what stands beside it. */
  units: readonly Unit[];
  /** From `linksOf`. */
  through: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Whether a file is there for tests or evals only. */
  isBeside: (file: string) => boolean;
}): Handed {
  const types = new Set(
    units.flatMap(({ body }) =>
      [...body.matchAll(TYPES)].map((m) => (m[1] ?? m[2]).split('.').at(-1)!)
    )
  );
  /** What a name stands for in a file: what it is set to, what a function of
   * that name gives back, or what a parameter gets. */
  let searches = 0;
  const valuesIn = ({ body }: Unit, name: string): string[] => {
    searches++;
    const find = (form: string) =>
      [...body.matchAll(new RegExp(form, 'g'))].slice(0, MAX_NAMES);
    const after = (m: RegExpMatchArray) => m.index! + m[0].length;
    const isIt = new RegExp(`\\b${name}\\b`);
    return [
      ...find(
        `${own(name)}(?:(?:\\s*,\\s*\\w+)*\\s*(?=:=)|\\s*(?::\\s*[^=:;(){}\\n]{1,99})?)(?::=|\\|\\|=|=(?![=>~]))|\\b${name}(?:(?<=\\(\\s*:${name})\\s*\\)\\s*(?:\\{|do\\b)|\\s+by\\s+lazy\\s*\\{)`
      ).map((m) => valueAt(body, after(m))),
      // `private readonly Canned _client = new();`
      ...find(`\\b${name}\\b(?<=(\\w+)\\s${name})(?=\\s*=\\s*new\\()`).map(
        (m) => m[1]
      ),
      ...find(`\\b${name}\\b${declared(name)}(?=\\s*[(\\n=,])`).flatMap((m) =>
        resultsAt(body, after(m))
      ),
      // `func run(client Client) {`, then `run(canned)`
      ...find(
        `\\b${name}\\b(?<=${declared('(\\w+)')}\\([^()]{0,500})(?=[^\\n;]{0,500}[{=\\n])`
      ).flatMap((m) => {
        const open = body.lastIndexOf('(', m.index);
        const at = argumentsAt(body, open).findIndex((p) => isIt.test(p));
        return find(`\\b${m[1] ?? m[2]}\\(`).flatMap(
          (call) => argumentsAt(body, after(call) - 1)[at] ?? []
        );
      }),
    ];
  };
  /** The values that wait to be looked at. */
  const queue = new Map<string, { unit: Unit; value: string }>();
  const add = (unit: Unit, values: readonly string[]) => {
    for (const value of values)
      queue.set(`${unit.file} ${value}`, { unit, value });
  };
  const known = new Map<string, boolean>();
  /** Whether a name stands for something of the eval: its own file says it, or
   * else one beside it. */
  const looksUp = (unit: Unit, name: string): boolean => {
    const key = `${unit.file} ${name}`;
    const before = known.get(key);
    if (before !== undefined) return before;
    const by = [unit, ...units].find((u) => {
      const isSeen = u === unit || outerNamesOf(u).has(name);
      const values = isSeen ? valuesIn(u, name) : [];
      add(u, values);
      return values.length > 0;
    });
    known.set(key, !!by);
    return !!by;
  };
  /** Whether it is known what each name stands for, and none is a client. */
  let isWritten = true;
  const found = new Set<string>();
  const isKnown = (unit: Unit, path: string) => {
    const [name] = path.split(/\W/);
    const isFound =
      found.has(`${unit.file} ${name}`) ||
      IS_CONTEXT.test(name) ||
      !!through.get(unit.file)?.has(path) ||
      valuesIn(unit, name).length > 0;
    if (isFound) found.add(`${unit.file} ${name}`);
    return isFound;
  };
  /** Whether a value is or holds such an object as a whole: `q.text` is a part
   * of one. The names it stands on are looked up later. */
  const holdsOwn = (unit: Unit, value: string): boolean => {
    if (NAMELESS.test(value)) return true;
    const text = value.replace(/\$this\.|\b(?:this|self)\.|[$@]/g, '');
    const word = /(?<![\w.])[\p{L}_]\w*(?:\s*[?!]?\.\s*\w+)*/gu;
    for (let m = word.exec(text); m; m = word.exec(text)) {
      const names = m[0].split(/\s*[?!]?\.\s*/);
      const from = text.slice(word.lastIndex).search(/\S|$/) + word.lastIndex;
      const isLabel = /^(?::(?!:)|=(?![=>~]))/.test(text.slice(from, from + 2));
      // `[]Case{…}`: a list of cases.
      if (isLabel || /[\]<]\s*$/.test(text.slice(0, m.index))) continue;
      if (IS_WORD.test(m[0])) continue;
      if (names.length > 1 && MAKES.test(names.at(-1)!)) names.pop();
      if (types.has(names.at(-1) ?? '')) {
        const end = /[({]/.test(text[from]) ? closing(text, from) + 1 : from;
        if (!/^\s*[?!]?\./.test(text.slice(end))) return true;
      } else if (names.length === 1) {
        const isOwn = looksUp(unit, names[0]);
        isWritten &&= isOwn || isKnown(unit, m[0]);
        // What its own function gets is looked at in there.
        if (isOwn && text[from] === '(') word.lastIndex = closing(text, from);
      } else isWritten &&= isKnown(unit, m[0]);
    }
    return false;
  };

  const [unit] = units;
  const { file, body } = unit;
  let uses = 0;
  const addAt = (from: number) => {
    if (uses++ < MAX_USES) add(unit, givenTo(unit, from));
  };
  for (const m of body.matchAll(PUTS)) addAt(m.index + m[0].length);
  const values = new Set<string>();
  for (const { 0: name, index } of body.matchAll(PATH)) {
    const to = through.get(file)?.get(name);
    if (!to || isBeside(to)) continue;
    addAt(index + name.length);
    const value =
      /(\w+)\s*(?::[^=\n]*)?(?::=|\|\|=|(?<![=!<>])=)\s*(?:(?:new|await|const|try[!?]?)\s+|[&*(]\s*)*$/.exec(
        body.slice(Math.max(0, index - 200), index)
      );
    if (value) values.add(value[1]);
  }
  for (const name of values)
    for (const m of body.matchAll(
      new RegExp(`${own(name)}(?=\\s*[?!]*\\.)`, 'g')
    ))
      addAt(m.index + m[0].length);
  if (uses > MAX_USES) return 'its own';
  const isOwnText = (arg: string) => {
    const value = arg.replace(/^\w+\s*(?::(?!:)|=(?![=>]))\s*/, '');
    const isLambda =
      LAMBDA.test(value) ||
      (HAS_BARE_BLOCKS.test(file) && value.startsWith('{'));
    return isLambda && saysText(value);
  };
  if ([...queue.values()].some((q) => split(q.value).some(isOwnText)))
    return 'its own';
  for (const { unit: by, value } of queue.values())
    if (searches > MAX_NAMES || holdsOwn(by, value)) return 'its own';
  return isWritten ? 'written' : 'other';
}
