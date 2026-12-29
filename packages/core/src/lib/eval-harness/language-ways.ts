/**
 * Whether a test in a language that is not parsed surely comes to a call:
 * nothing before the call may leave the test, and no condition stands around
 * the call or the test. Read from braces and indentation. What is not proven
 * is a no. Pure.
 */
import { TEST_MARKS } from './language-checks';
import type { Unit } from './language-links';

/** A statement, or the first line of a block. */
interface Part {
  /** Its own text, without what stands inside its braces. */
  text: string;
  parent: Part | null;
  depth: number;
  indent: number;
  /** How many of its braces are still open. */
  opens: number;
  /** Whether a block has started, so that the next `;` ends it. */
  hasBlock: boolean;
  /** Whether the run surely comes to its start. */
  isClear: boolean;
  /** Whether something inside it may have left it. */
  isLeft: boolean;
  isTest: boolean;
  /** Whether marks for a newer system stand right before it. */
  isNewer: boolean;
  /** Holds tests or functions: the file, a class, a group of tests. */
  isHolder: boolean;
  /** What `CONDITION` said about the first `size` signs of its text. */
  asks: { size: number; isCondition: boolean };
}
/** A piece of a statement: where it starts in the code and in its text. */
interface Piece {
  at: number;
  offset: number;
  part: Part;
}

/** Larger, longer or deeper code is not read: no person wrote it as a test. */
const MAX_LINES = 50_000;
const MAX_TEXT = 2_000;
const MAX_DEPTH = 60;
const MAX_USES = 1_000;

/** Ends the test, the function or a round of the loop. What only fails a test,
 * such as `t.Fatal`, is not in here: a failed test is seen. */
export const LEAVES =
  /(?<![.\w$@:])(?:return|break|continue|goto)\b|(?<![.\w$@:])next\s{0,9}(?:$|if\b|unless\b)|\b(?:[eE]xit|die)\s{0,9}(?:\(|$|if\b|unless\b)/;
/** Runs what it is given only when there is a value. */
const WITH_A_VALUE = '\\bOptional\\.|\\.(?:ifPresent|and_then|map_or)';
/** What stands inside may not run. In Rust `#[case]` marks a parameter. */
const CONDITION = new RegExp(
  `(?<![.\\w$@]|#\\[)(?:if|unless|els?e?if|else|switch|case|when|match|guard|catch|rescue)\\b|\\bcond\\s{1,9}do\\b|\\bdefault\\s{0,9}:(?!:)|\\bwith\\b[\\s\\S]*<-|\\?\\.\\w+\\s{0,9}$|${WITH_A_VALUE}|(?:&&|\\|\\||\\?\\??|\\?:)\\s{0,9}$`
);
/** What leaves one of these leaves what is around it too. */
const PLAIN_BLOCK =
  /^\W*(?:await\s+)?(?:for|foreach|while|until|loop|repeat|try|do|begin|using|lock|synchronized|unsafe|finally|ensure|select)\b|\.(?:each|forEach)\b|^\s*$/;
/** A function without a name starts here: what leaves it leaves only it. */
const CLOSURE =
  /(?:\bfunc(?:tion)?\b[^{}]*|[=-]>|\|[^|]*\||[(,=:]\s{0,9}\([^()]*\)(?:\s{0,9}async)?)\s*$/;
/** A `;` in the first line of a block: `if err := f(); err != nil {`. */
const GOES_ON = /^\s*(?:else\s+)?(?:(?:if|switch)\s+[^(\s]|for\b)/;
/** What starts a new statement behind a block on one line: `if a { … } b()`. */
const NEXT =
  /^\s*(?!(?:else|catch|rescue|finally|ensure|while|until|if|unless|do|end|and|or)\b)[\w$@]|^\s+\(/;
const ATTRIBUTE = /^\s*(?:@[\w.:]+\s*(?:\([\s\S]*\))?|#?!?\[[\s\S]*\])\s*$/;
const TYPE =
  /^\s*(?:(?:public|private|protected|internal|abstract|final|open|sealed|static|partial|data|export|pub(?:\([^()]*\))?)\s+)*(?:class|module|object|companion|interface|trait|extension|namespace|defmodule|impl|mod|struct|enum)\b/;
/** Swift: the newest of the systems that every Mac with an Xcode of today has:
 * Xcode 15 asks for macOS 13. The others are of the same year. */
const OLDEST: Readonly<Record<string, number>> = {
  ...{ macOS: 13, OSX: 13, macCatalyst: 16 },
  ...{ iOS: 16, iPadOS: 16, tvOS: 16, watchOS: 9 },
};
const AVAILABLE = /@available\s{0,9}\([^()]*\)/g;
/** Leaves only the marks for a system that need not be there:
 * `@available(macOS 15, *)`. */
const withoutOldMarks = (code: string, systems: Unit['systems'] = {}) =>
  code.replace(AVAILABLE, (mark) => {
    const asked = mark.matchAll(
      /\b(\w{1,9}OS|OSX|macCatalyst)[A-Za-z]{0,30}[\s,]{1,9}(?:introduced:\s{0,9})?(\d+)/g
    );
    const isNewer = [...asked].some(
      ([, system, version]) =>
        Number(version) > Math.max(OLDEST[system] ?? 0, systems[system] ?? 0)
    );
    return isNewer || /\bunavailable\b/.test(mark)
      ? mark
      : mark.replace(/[^\n]/g, ' ');
  });
const isForNewer = (text: string) => /@available\b/.test(text);
/** Marks without what they stand on. */
const ONLY_MARKS =
  /^(?![\s\S]*\b(?:func|class|struct|enum|extension|actor|init|var|let)\b)\s*@/;
const IGNORED_LINE = /^\s*#(?:pragma|region|endregion|nullable)\b/;

/** In a statement, what follows one of these may not run. */
const SOMETIMES = new RegExp(
  `(?:[\\w)\\]"'\`]|^)\\s{0,9}(?:&&|\\|\\|)|\\?(?:[?:]|\\.\\w+\\()|${WITH_A_VALUE}|(?:^|[\\s)])\\?\\s|^\\s*:\\s|(?<![.\\w])(?:and|or|else|then|catch|rescue)\\b`
);
const ASKS =
  /(?<![.\w$@]|#\[)(?:if|unless|while|until|switch|case|match|when|guard|els?e?if)\b/g;
/** Statements that only show or compare a value: nothing is called with it. */
export const SHOWS =
  /(?:(?<![a-zA-Z])|(?=[A-Z]))(?:[aA]ssert|[eE]xpect|[rR]equire|[sS]hould|[eE]quals?|[vV]erify|[cC]heck|[SF]?[pP]rint|[lL]og|[eE]rror|[fF]atal|[fF]ail|[dD]iff|[pP]anic|[tT]hrow)(?:f|ln|s|ed)?(?![a-z])|\bnil\b/;
/** Starts code that runs only when something calls it. */
const LATER = /[=-]>|\bfunc(?:tion)?\b|\bfn\b|\|[^|]*\|/;
/** A parameter that is a function, by its type. */
const TAKES =
  /\bfunc\(|->|(?:Function|Func|Action|Callback|Closure|[cC]allable|Consumer|Supplier|Runnable|Executable)\b|^\s*&(?!self\b)\w+\s*$/;
/** Runs before every test. */
const SETS_UP = /\b(?:before|set_?up|around)/i;

/** What marks one statement as a test. */
const MARKS: Readonly<Record<string, RegExp>> = {
  ...TEST_MARKS,
  // Also the methods of a suite.
  go: /^func (?:\([^()]*\) )?(?:Test|Fuzz|Example)\w*\(/,
  // Kotest and ScalaTest give a test no name of its own.
  jvm: /@(?:\w+\.)*(?:Test|ParameterizedTest|RepeatedTest|TestFactory)\b|\bvoid\s+test\w*\(|(?<![.\w])(?:test|it|[tT]hen|should|scenario)\(|\bin\s*$/,
  rust: /#\[\s*(?:\w+[.:]+)*(?:test|rstest|test_case)\s*[\](]/,
  // Without `@Test` only in a class, so never in the first column.
  swift: /@Test\b|^\s+(?:[\w@()]+\s+)*func\s+test\w*\s*\(/,
};

/** How many of the brackets in a text are still open; below 0 when it closes
 * some of an earlier line. */
function openBrackets(text: string) {
  let open = 0;
  for (const sign of text.match(/[()]/g) ?? []) open += sign === '(' ? 1 : -1;
  return open;
}
function isCondition({ text, asks }: Part) {
  if (asks.size !== text.length) {
    asks.size = text.length;
    asks.isCondition = CONDITION.test(text) || isForNewer(text);
  }
  return asks.isCondition;
}
/** Whether a call may not be made because of the statement it stands in. */
export function mayNotRun({
  before,
  after,
}: {
  before: string;
  after: string;
}): boolean {
  // Ruby: `ask(q) if key`.
  if (SOMETIMES.test(before) || /(?<![.\w$@:])(?:if|unless)\b/.test(after))
    return true;
  const word = [...before.matchAll(ASKS)].at(-1);
  if (!word) return false;
  const rest = before.slice(word.index + word[0].length);
  if (/\bdo:|[=-]>|:\s/.test(rest)) return true;
  // Without brackets it is a part of the condition: `if Ask() != nil {`.
  return /^\s*\(/.test(rest) && openBrackets(rest) <= 0;
}
/** The names that a statement gives to what it makes. */
function namesIn(text: string): string[] {
  const each =
    /\bfor(?:each)?\b[^=:]{0,99}?(\w+)\s{0,9}(?::=\s{0,9}range|:|in|of)\s/.exec(
      text
    );
  if (each) return [each[1]];
  const left = /^([\s\S]*?)(?::=|(?<![=!<>])=(?![=>~]))/.exec(text)?.[1];
  return [
    left && /(\w+)\W*$/.exec(left.split(/[,:]/, 1)[0])?.[1],
    /\bfunc\s+\([^()]*\)\s*(\w+)/.exec(text)?.[1],
    /\b(?:func|fun|fn|defp?|function|class|object|val|var)\s+(?:<[^<>]*>\s*)?(?:\w+\.)?(\w+)/.exec(
      text
    )?.[1],
    // `void ask(` and `Future<void> ask(`, but not `await ask(`
    /(?<!\b(?:await|return|new|throw|yield|not|and|or|in))(?<=[\w>\]?])\s+(\w+)\s*\(/.exec(
      text
    )?.[1],
    // Ruby: `let(:asker) { … }`
    /\b(?:let!?|subject)\s*\(:(\w+)/.exec(text)?.[1],
    ...(/\bsubject\b/.test(text) ? ['subject', 'is_expected'] : []),
  ].filter((name): name is string => !!name && name !== '_');
}

/** `f func(string)` of `func withKey(t *testing.T, f func(string)) error`. */
function lastParameter(text: string, name: string) {
  const opening = /\s{0,9}(?:<.{0,200}?>)?\(/y;
  let from = 0;
  for (let at = text.indexOf(name); at >= 0 && !from;) {
    opening.lastIndex = at + name.length;
    if (opening.test(text)) from = opening.lastIndex;
    at = text.indexOf(name, at + 1);
  }
  if (!from) return '';
  let depth = 0;
  for (const { 0: sign, index } of text.matchAll(/[-=]>|[()<>[\],]/g)) {
    if (index < from || sign.length > 1) continue;
    if (sign === ',' && depth === 0) from = index + 1;
    else if (/[(<[]/.test(sign)) depth++;
    else if (sign !== ',' && --depth < 0) return text.slice(from, index);
  }
  return text.slice(from);
}
function addTo<K>(lists: Map<K, number[]>, key: K, at: number) {
  const list = lists.get(key);
  if (list) list.push(at);
  else lists.set(key, [at]);
}

interface Code extends Pick<Unit, 'language' | 'lexed' | 'systems'> {
  /** Without comments and the contents of strings, line for line. */
  code: string;
}
const newPart = (more: Pick<Part, 'parent' | 'indent' | 'isClear'>): Part => ({
  text: '',
  depth: (more.parent?.depth ?? 0) + 1,
  opens: 0,
  hasBlock: false,
  isLeft: false,
  isTest: false,
  isNewer: false,
  isHolder: false,
  asks: { size: 0, isCondition: false },
  ...more,
});

/** The code cut into statements, in order; null when it cannot be read. */
function piecesOf({ code, lexed, language, systems }: Code): Piece[] | null {
  const mark = MARKS[language];
  const lines = withoutOldMarks(code, systems).split('\n');
  if (!mark || lines.length > MAX_LINES) return null;
  /** Lines that start inside a string. */
  const inString = new Set<number>();
  for (const { at, end, text } of lexed.strings)
    if (text.includes('\n'))
      for (let l = lexed.lineAt(at) + 1; l <= lexed.lineAt(end); l++)
        inString.add(l);
  const pieces: Piece[] = [];
  // The file: it stays open, and what leaves it leaves all that follows.
  const root = newPart({ parent: null, indent: -1, isClear: true });
  root.opens = 1;
  root.isHolder = true;
  let top = root;
  /** The open braces. `wasLeft` is there for one that starts a closure. */
  const braces: { part: Part; wasLeft?: boolean }[] = [];
  /** Whether attributes of a test stand right before the next statement. */
  let isMarked = false;
  let isNewer = false;
  const close = () => {
    const { text, parent } = top;
    if (!parent) return;
    top.isTest ||= mark.test(text);
    top.isHolder ||= TYPE.test(text);
    if (top.isTest)
      for (let p: Part | null = parent; p && !p.isHolder; p = p.parent)
        p.isHolder = true;
    isMarked =
      (top.isTest || isMarked) && (!/\w/.test(text) || ATTRIBUTE.test(text));
    isNewer =
      (top.isNewer || isForNewer(text)) &&
      (!/\w/.test(text) || ONLY_MARKS.test(text));
    const goesThrough =
      isCondition(top) || PLAIN_BLOCK.test(text) || openBrackets(text) < 0;
    if (LEAVES.test(text) || (top.isLeft && goesThrough)) parent.isLeft = true;
    top = parent;
  };
  const open = (indent: number) => {
    while (top.opens === 0 && top.indent >= indent) close();
    const isClear =
      top.isClear &&
      !top.isLeft &&
      !isNewer &&
      (top === root || !isCondition(top));
    top = newPart({ parent: top, indent, isClear });
    top.isTest = isMarked;
    top.isNewer = isNewer;
    isMarked = false;
    isNewer = false;
  };
  let next = 0;
  for (const [i, line] of lines.entries()) {
    const from = next;
    next += line.length + 1;
    const indent = line.search(/\S/);
    if (indent < 0 || IGNORED_LINE.test(line)) continue;
    if (line.replace(/\s+/g, ' ').length > MAX_TEXT) return null;
    let isNew = !inString.has(i + 1);
    if (isNew) while (top.opens === 0 && top.indent > indent) close();
    let isBehindBlock = false;
    // `{` alone belongs to the line above it. With more, it is a value.
    if (isNew && /^\s*\{\s*\S/.test(line)) open(indent);
    for (const m of line.matchAll(/([^{};]*)([{};]|$)/g)) {
      const [, text, sign] = m;
      if (/\S/.test(text)) {
        isNew ||= isBehindBlock && NEXT.test(text);
        if (top === root || (isNew && !/^\s*[)\],.]/.test(text))) open(indent);
        pieces.push({ at: from + m.index, offset: top.text.length, part: top });
        top.text += text;
        isNew = false;
        if (top.text.length > MAX_TEXT * 2 || top.depth > MAX_DEPTH)
          return null;
      }
      if (sign === '{') {
        const wasLeft = CLOSURE.test(top.text) ? top.isLeft : undefined;
        braces.push({ part: top, wasLeft });
        top.opens++;
        top.hasBlock ||= openBrackets(top.text) <= 0;
        isNew = true;
      } else if (sign === ';') isNew = top.hasBlock || !GOES_ON.test(top.text);
      const brace = sign === '}' ? braces.pop() : undefined;
      if (brace) {
        while (top !== brace.part && top !== root) close();
        top.opens--;
        top.isLeft = brace.wasLeft ?? top.isLeft;
        isNew = line.slice(0, m.index + text.length).trim() === '';
        isBehindBlock = top.hasBlock;
      }
    }
  }
  while (top !== root) close();
  return pieces;
}

/** Reads the statement around a place, before and after it. */
const aroundIn = (pieces: readonly Piece[]) => (at: number) => {
  let [low, high] = [0, pieces.length - 1];
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (pieces[mid].at <= at) low = mid;
    else high = mid - 1;
  }
  const { part, at: start, offset } = pieces[low];
  const cut = offset + at - start;
  return {
    part,
    before: part.text.slice(0, cut),
    after: part.text.slice(cut),
  };
};
/** The test or function that a statement is in; null between those. */
const bodyOf = (part: Part) => {
  let body: Part | null = null;
  for (let p: Part | null = part; p && !p.isHolder; p = p.parent) body = p;
  return body;
};
/** What a place stands in, each without what is inside its braces. */
export interface Around {
  /** The statement. */
  near: string;
  /** The function, or the whole statement outside of one. */
  own: string | null;
  /** The classes and modules around that, the nearest first. */
  within: string[];
}
/** Reads what is around a place; null when the code cannot be read. */
export function textsAround(unit: Code): (at: number) => Around | null {
  const pieces = piecesOf(unit);
  if (!pieces?.length) return () => null;
  const around = aroundIn(pieces);
  return (at: number): Around => {
    const { part } = around(at);
    const body = bodyOf(part);
    const within: string[] = [];
    for (let p = body ? body.parent : part; p; p = p.parent)
      within.push(p.text);
    return { near: part.text, own: body?.text ?? null, within };
  };
}

/** What a file for tests declares, or all of them together. */
export interface Helpers {
  /** The names of its functions that are no tests. */
  functions: ReadonlySet<string>;
  /** Those that may not run a function they are given:
   * `func withKey(f func()) { if … { return }; f() }`. */
  mayDrop: ReadonlySet<string>;
}
export interface Ways extends Helpers {
  /** For the places where the file names something: whether a test in it surely
   * comes to them and to each use of what is made there, also through the
   * fields and functions of the file. Where the place itself is the call
   * (`isCall`), what comes after it does not matter. In a file without tests,
   * any function will do. */
  comesTo: (starts: readonly number[], isCall?: boolean) => boolean;
}
/** How one function or test was reached. */
interface Body {
  /** What other code calls it by. */
  names: string[];
  isCalled: boolean;
  isClear: boolean;
  /** Whether no use is known that comes after one in it. */
  isEnd: boolean;
  through: Set<string>;
}

/** Reads a file for tests. `others` is what the ones next to it declare. */
export function waysIn(
  { language, lexed, code: source, systems }: Code,
  others: Helpers = { functions: new Set(), mayDrop: new Set() }
): Ways {
  const functions = new Set<string>();
  const mayDrop = new Set<string>();
  // Kotlin: fun `asks if the key is set`() { … }
  const code = source.replace(/`[^`\n]+`/g, (m) => 'x'.repeat(m.length));
  const pieces = piecesOf({ language, lexed, code, systems });
  // Ruby: a condition behind a whole test, as in `end if key`.
  const isBehind =
    language === 'ruby' && /(?:^[ \t]*end|\})[ \t]+(?:if|unless)\b/m.test(code);
  if (!pieces?.length || isBehind)
    return { functions, mayDrop, comesTo: () => false };
  const hasTests = pieces.some((p) => p.part.isTest);
  const around = aroundIn(pieces);
  const isClearAt = (at: number) => {
    const place = around(at);
    return place.part.isClear && !mayNotRun(place);
  };
  const bodyAt = (at: number) => bodyOf(around(at).part);
  const helpers = new Set<Part>();
  for (const { part } of pieces) {
    const body = bodyOf(part);
    if (body && !body.isTest) helpers.add(body);
  }
  /** Elixir: `defp run(nil), do: :ok` is one of several heads. */
  const isOneOfMany = new Set<string>();
  for (const { text } of helpers)
    for (const name of namesIn(text)) {
      if (language === 'elixir' && functions.has(name)) isOneOfMany.add(name);
      functions.add(name);
    }
  let words: Map<string, number[]> | undefined;
  const placesOf = (name: string) => {
    if (!words) {
      words = new Map();
      for (const m of code.matchAll(/[\p{L}\p{N}_]+/gu))
        addTo(words, m[0], m.index);
    }
    return words.get(name) ?? [];
  };
  const isCalledOn = (name: string, at: number) => {
    const call =
      language === 'ruby'
        ? /(?:\(\))?\s{0,99}\.\s{0,9}\w/y
        : /(?:\(\))?\s{0,99}[?!]{0,2}\.\s{0,99}\w*\s{0,9}(?:<[^<>\n]{0,99}>)?\(|\(/y;
    call.lastIndex = at + name.length;
    return call.test(code);
  };
  /** Given to something else, which may make the call with it. */
  const isGivenAway = (name: string, at: number) => {
    const { before } = around(at);
    const end = at + name.length;
    return (
      /(?:[(,:=]|\b(?:range|in|of))\s{0,9}[&*$@]{0,2}$/.test(before) &&
      /^\s{0,3}(?:[,;)\]}\n]|$)/.test(code.slice(end, end + 5)) &&
      // `options = append(options, more)`
      !namesIn(before).includes(name)
    );
  };
  /** Whether a statement only shows or compares what it is given. */
  const onlyShows = (at: number) => {
    const { before } = around(at);
    return (
      SHOWS.test(before) &&
      !(before.match(/\w+/g) ?? []).some(
        (word) => functions.has(word) || others.functions.has(word)
      )
    );
  };
  /** Where something may be called on a value, by the body it is in. `shown` are
   * those that count only when the value is a function. */
  type Uses = Map<Part | null, number[]>;
  const uses = new Map<string, { called: Uses; shown: Uses }>();
  const usesOf = (name: string) => {
    let found = uses.get(name);
    if (!found) {
      found = { called: new Map(), shown: new Map() };
      for (const at of placesOf(name))
        if (isCalledOn(name, at)) addTo(found.called, bodyAt(at), at);
        else if (isGivenAway(name, at))
          addTo(onlyShows(at) ? found.shown : found.called, bodyAt(at), at);
      uses.set(name, found);
    }
    return found;
  };
  /** What a statement and those around it make: `s := &Server{a: New(fake)}`.
   * `isKept` is there for a function that has still to be called. */
  const madeAt = (at: number) => {
    const { part, before, after } = around(at);
    const body = bodyOf(part);
    const isKept = (text: string) => LATER.test(text.replace(/^[^=]*:?=/, ''));
    const made = namesIn(before).map((name) => ({
      name,
      isKept: isKept(before),
    }));
    if (part !== body)
      for (let p = part.parent; p && p !== body && !p.isHolder; p = p.parent)
        for (const name of namesIn(p.text))
          made.push({ name, isKept: isKept(p.text) });
    // `a: Asker`, `a *Asker` and `Asker a`
    for (const typed of [
      /(\w+)\s{0,9}:?\s{0,9}[*&?[\]]{0,9}$/.exec(before)?.[1],
      /^[\w.]+(?:<[^<>]*>)?[?!*&[\]]*\s+(\w+)/.exec(after)?.[1],
    ])
      if (typed) made.push({ name: typed, isKept: false });
    return made;
  };
  for (const body of helpers)
    for (const name of namesIn(body.text)) {
      const last = lastParameter(body.text, name);
      // Rust: `<F: Fn(String)>(run: F)`.
      const isTyped = TAKES.test(last) || /\bFn(?:Mut|Once)?\b/.test(body.text);
      const given = (last.match(/\w+/g) ?? [])
        .flatMap((word) => usesOf(word).called.get(body) ?? [])
        // Elixir names no types: `fun.(key)`.
        .filter((at) => isTyped || /^\w+\.\(/.test(around(at).after));
      const yields = placesOf('yield').filter((at) => bodyAt(at) === body);
      if (![...given, ...yields].every(isClearAt)) mayDrop.add(name);
    }
  /** Whether a place is in a function that is given to one of those. */
  const isDropped = (at: number) => {
    const { part, before } = around(at);
    const body = bodyOf(part);
    const drops = (text: string) =>
      (text.match(/\w+/g) ?? []).some(
        (name) =>
          mayDrop.has(name) ||
          (others.mayDrop.has(name) && !functions.has(name))
      );
    if (LATER.test(before) && drops(before)) return true;
    for (let p = part.parent; p; p = p.parent)
      if ((p !== body || p.isTest) && drops(p.text)) return true;
    return false;
  };
  /** Dart: whether the function that holds a test surely runs. */
  const isStarted = (test: Part) => {
    let holder = test;
    while (holder.parent?.parent) holder = holder.parent;
    const name = /^\s*(?:[\w<>]+\s+)?(\w+)\s*\([^()]*\)\s*(?:async\s*)?$/.exec(
      holder.text
    )?.[1];
    if (language !== 'dart' || holder === test || !name || name === 'main')
      return true;
    const calls = placesOf(name).filter((at) => around(at).part !== holder);
    return calls.length > 0 && calls.every(isClearAt);
  };

  const comesTo = (starts: readonly number[], isCall = false): boolean => {
    if (starts.length > MAX_USES) return false;
    const bodies = new Map<Part, Body>();
    const queue: { at: number; through: string }[] = [];
    const seen = new Set<string>();
    const add = (places: Iterable<number>, through = '') => {
      for (const at of places)
        if (!seen.has(`${at} ${through}`)) {
          seen.add(`${at} ${through}`);
          queue.push({ at, through });
        }
    };
    add(starts);
    for (const { at, through } of queue) {
      if (queue.length > MAX_USES) return false;
      const own = bodyAt(at);
      let isEnd = true;
      for (const { name, isKept } of isCall ? [] : madeAt(at)) {
        if (placesOf(name).length > MAX_USES) return false;
        const { called, shown } = usesOf(name);
        for (const found of isKept ? [called, shown] : [called]) {
          // What a test makes for itself, no other test uses.
          const later = own?.isTest
            ? (found.get(own) ?? [])
            : [...found.values()].flat();
          // In a loop, one that stands above comes again after this one.
          if (later.some((x) => (own?.isTest ? x > at : x !== at)))
            isEnd = false;
          add(later);
        }
      }
      if (!own) {
        // `describe Asker do … described_class.new`
        if (language === 'ruby')
          for (const name of ['described_class', 'subject'])
            add(placesOf(name));
        continue;
      }
      let body = bodies.get(own);
      if (!body) {
        const names = own.isTest ? [] : namesIn(own.text);
        body = {
          names,
          isCalled: false,
          isClear: !names.some((name) => isOneOfMany.has(name)),
          isEnd: false,
          through: new Set(),
        };
        bodies.set(own, body);
        for (const name of names) {
          const calls = placesOf(name).filter((other) => bodyAt(other) !== own);
          if (calls.length > 0) body.isCalled = true;
          add(calls, name);
        }
      }
      body.isClear &&= isClearAt(at) && !isDropped(at);
      body.isEnd ||= isEnd;
      body.through.add(through);
    }
    // A function that may end early is no way to what it calls.
    const blocked = new Set<string>();
    for (let size = -1; size < blocked.size;) {
      size = blocked.size;
      for (const body of bodies.values()) {
        if ([...body.through].some((name) => blocked.has(name)))
          body.isClear = false;
        if (!body.isClear) for (const name of body.names) blocked.add(name);
      }
    }
    return [...bodies].some(
      ([part, body]) =>
        body.isClear &&
        body.isEnd &&
        !body.isCalled &&
        (!hasTests || (part.isTest ? isStarted(part) : SETS_UP.test(part.text)))
    );
  };
  return { functions, mayDrop, comesTo };
}

/** What several files for tests declare. */
export function helpersOf(units: readonly Unit[]): Helpers {
  const [functions, mayDrop] = [new Set<string>(), new Set<string>()];
  for (const unit of units) {
    const ways = waysIn({ ...unit, code: unit.body });
    for (const name of ways.functions) functions.add(name);
    for (const name of ways.mayDrop) mayDrop.add(name);
  }
  return { functions, mayDrop };
}
