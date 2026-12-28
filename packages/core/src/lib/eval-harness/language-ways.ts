/**
 * Whether a test in a language that is not parsed surely comes to a call:
 * nothing before the call may leave the test, and no condition stands around
 * the call or the test. Read from braces and indentation. What is not proven
 * is a no. Pure.
 */
import { TEST_MARKS } from './language-checks';
import { PATH, type Unit } from './language-links';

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
  /** Whether a test stands inside it. */
  holdsTests: boolean;
  /** What `CONDITION` said about the first `size` signs of its text. */
  asks: { size: number; isCondition: boolean };
}
/** A piece of a statement: where it starts in the code and in its text. */
interface Piece {
  at: number;
  offset: number;
  part: Part;
}

/** Longer or deeper code is not read: no person wrote it as a test. */
const MAX_TEXT = 2_000;
const MAX_DEPTH = 60;
const MAX_USES = 1_000;

/** Ends the test, the function or a round of the loop. What only fails a test,
 * such as `t.Fatal`, is not in here: a failed test is seen. */
const LEAVES =
  /(?<![.\w$@:])(?:return|break|continue)\b|(?<![.\w$@:])next\s{0,9}(?:$|if\b|unless\b)|\b(?:[eE]xit|die)\s{0,9}(?:\(|$|if\b|unless\b)/;
/** Runs what it is given only when there is a value. */
const WITH_A_VALUE = '\\bOptional\\.|\\.(?:ifPresent|and_then|map_or)';
/** What stands inside may not run. */
const CONDITION = new RegExp(
  `(?<![.\\w$@])(?:if|unless|els?e?if|else|switch|case|when|match|guard|catch|rescue)\\b|\\bcond\\s{1,9}do\\b|\\bdefault\\s{0,9}:(?!:)|\\bwith\\b[\\s\\S]*<-|\\?\\.\\w+\\s{0,9}$|${WITH_A_VALUE}|(?:&&|\\|\\||\\?\\??|\\?:)\\s{0,9}$`
);
/** What leaves one of these leaves what is around it too. */
const PLAIN_BLOCK =
  /^\W*(?:await\s+)?(?:for|foreach|while|until|loop|repeat|try|do|begin|using|lock|synchronized|unsafe|finally|ensure|select)\b|\.(?:each|forEach)\b|^\s*$/;
/** A function without a name starts here: what leaves it leaves only it. */
const CLOSURE =
  /(?:\bfunc(?:tion)?\b[^{}]*|[=-]>|\|[^|]*\||[(,=:]\s{0,9}\([^()]*\)(?:\s{0,9}async)?)\s*$/;
/** A `;` in the first line of a block: `if err := f(); err != nil {`. */
const GOES_ON = /^\s*(?:else\s+)?(?:(?:if|switch)\s+[^(\s]|for\b)/;
const ATTRIBUTE = /^\s*(?:@[\w.:]+\s*(?:\([\s\S]*\))?|#?!?\[[\s\S]*\])\s*$/;
const IGNORED_LINE = /^\s*#(?:pragma|region|endregion|nullable)\b/;

/** In a statement, what follows one of these may not run. */
const SOMETIMES = new RegExp(
  `(?:[\\w)\\]"'\`]|^)\\s{0,9}(?:&&|\\|\\|)|\\?(?:[?:]|\\.\\w+\\()|${WITH_A_VALUE}|(?:^|[\\s)])\\?\\s|^\\s*:\\s|(?<![.\\w])(?:and|or|else|then|catch|rescue)\\b`
);
const ASKS =
  /(?<![.\w$@])(?:if|unless|while|until|switch|case|match|when|guard|els?e?if)\b/g;
/** Statements that only show or compare a value: nothing is called with it. */
const SHOWS =
  /assert|expect|require|should|equal|verify|check|print|log|error|fatal|fail|diff|panic|throw|nil\b/i;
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
    asks.isCondition = CONDITION.test(text);
  }
  return asks.isCondition;
}
/** Whether a call may not be made because of the statement it stands in. */
function mayNotRun({ before, after }: { before: string; after: string }) {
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

function addTo<K>(lists: Map<K, number[]>, key: K, at: number) {
  const list = lists.get(key);
  if (list) list.push(at);
  else lists.set(key, [at]);
}

interface Code extends Pick<Unit, 'language' | 'lexed'> {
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
  holdsTests: false,
  asks: { size: 0, isCondition: false },
  ...more,
});

/** The code cut into statements, in order; null when it cannot be read. */
function piecesOf({ code, lexed, language }: Code): Piece[] | null {
  const mark = MARKS[language];
  if (!mark) return null;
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
  let top = root;
  /** The open braces. `wasLeft` is there for one that starts a closure. */
  const braces: { part: Part; wasLeft?: boolean }[] = [];
  /** Whether attributes of a test stand right before the next statement. */
  let isMarked = false;
  const close = () => {
    const { text, parent } = top;
    if (!parent) return;
    top.isTest ||= mark.test(text);
    if (top.isTest)
      for (let p: Part | null = parent; p && !p.holdsTests; p = p.parent)
        p.holdsTests = true;
    isMarked =
      (top.isTest || isMarked) && (!/\w/.test(text) || ATTRIBUTE.test(text));
    const goesThrough =
      isCondition(top) || PLAIN_BLOCK.test(text) || openBrackets(text) < 0;
    if (LEAVES.test(text) || (top.isLeft && goesThrough)) parent.isLeft = true;
    top = parent;
  };
  const open = (indent: number) => {
    while (top.opens === 0 && top.indent >= indent) close();
    const isClear =
      top.isClear && !top.isLeft && (top === root || !isCondition(top));
    top = newPart({ parent: top, indent, isClear });
    top.isTest = isMarked;
    isMarked = false;
  };
  let next = 0;
  for (const [i, line] of code.split('\n').entries()) {
    const from = next;
    next += line.length + 1;
    const indent = line.search(/\S/);
    if (indent < 0 || IGNORED_LINE.test(line)) continue;
    if (line.replace(/\s+/g, ' ').length > MAX_TEXT) return null;
    let isNew = !inString.has(i + 1);
    if (isNew) while (top.opens === 0 && top.indent > indent) close();
    // `{` alone belongs to the line above it. With more, it is a value.
    if (isNew && /^\s*\{\s*\S/.test(line)) open(indent);
    for (const m of line.matchAll(/([^{};]*)([{};]|$)/g)) {
      const [, text, sign] = m;
      if (/\S/.test(text)) {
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
      }
    }
  }
  while (top !== root) close();
  return pieces;
}

/** For the places where a file names something: whether a test in it surely
 * comes to them and to each use of what is made there, also through the fields
 * and functions of the file. Where the place itself is the call (`isCall`), what
 * comes after it does not matter. In a file without tests, any function will
 * do. */
export function waysIn({ language, lexed, code: source }: Code) {
  // Kotlin: fun `asks if the key is set`() { … }
  const code = source.replace(/`[^`\n]+`/g, (m) => 'x'.repeat(m.length));
  const pieces = piecesOf({ language, lexed, code });
  if (!pieces?.length) return () => false;
  const hasTests = pieces.some((p) => p.part.isTest);
  /** The statement around a place, before and after it. */
  const around = (at: number) => {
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
    for (let p: Part | null = part; p && !p.holdsTests; p = p.parent) body = p;
    return body;
  };
  /** What a statement and those around it make:
   * `s := &Server{asker: New(fake)}`. */
  const madeAt = (at: number) => {
    const { part, before, after } = around(at);
    const names = namesIn(before);
    const body = bodyOf(part);
    if (part !== body)
      for (let p = part.parent; p && p !== body && !p.holdsTests; p = p.parent)
        names.push(...namesIn(p.text));
    // `a: Asker`, `a *Asker` and `Asker a`
    const typed = [
      /(\w+)\s{0,9}:?\s{0,9}[*&?[\]]{0,9}$/.exec(before)?.[1],
      /^[\w.]+(?:<[^<>]*>)?[?!*&[\]]*\s+(\w+)/.exec(after)?.[1],
    ];
    return [...names, ...typed.filter((name) => name !== undefined)];
  };
  const isClearAt = (at: number) => {
    const place = around(at);
    return place.part.isClear && !mayNotRun(place);
  };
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
      /[(,:=]\s{0,9}[&*$@]{0,2}$/.test(before) &&
      /^\s{0,3}(?:[,;)\]}]|$)/m.test(code.slice(end, end + 5)) &&
      !SHOWS.test(before) &&
      // `options = append(options, more)`
      !namesIn(before).includes(name)
    );
  };
  /** Where something may be called on a value, by the body it is in. */
  const uses = new Map<string, Map<Part | null, number[]>>();
  const usesOf = (name: string) => {
    let byBody = uses.get(name);
    if (!byBody) {
      byBody = new Map();
      for (const at of placesOf(name))
        if (isCalledOn(name, at) || isGivenAway(name, at))
          addTo(byBody, bodyOf(around(at).part), at);
      uses.set(name, byBody);
    }
    return byBody;
  };

  return (starts: readonly number[], isCall = false): boolean => {
    if (starts.length > MAX_USES) return false;
    interface Body {
      /** What other code calls it by. */
      names: string[];
      isCalled: boolean;
      isClear: boolean;
      /** Whether no use is known that comes after one in it. */
      isEnd: boolean;
      through: Set<string>;
    }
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
      const own = bodyOf(around(at).part);
      let isEnd = true;
      for (const name of isCall ? [] : madeAt(at)) {
        if (placesOf(name).length > MAX_USES) return false;
        // What a test makes for itself, no other test uses.
        const later = own?.isTest
          ? (usesOf(name).get(own) ?? [])
          : [...usesOf(name).values()].flat();
        if (later.some((other) => other !== at)) isEnd = false;
        add(later);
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
          isClear: true,
          isEnd: false,
          through: new Set(),
        };
        bodies.set(own, body);
        for (const name of names) {
          const calls = placesOf(name).filter(
            (other) => bodyOf(around(other).part) !== own
          );
          if (calls.length > 0) body.isCalled = true;
          add(calls, name);
        }
      }
      body.isClear &&= isClearAt(at);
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
        (!hasTests || part.isTest || SETS_UP.test(part.text))
    );
  };
}

/** The files that a test file, or a helper of tests, surely comes to. `names`
 * says which name in it leads to which file. */
export function clearUses(
  unit: Unit,
  names: ReadonlyMap<string, string>
): string[] {
  const starts = new Map<string, number[]>();
  for (const { 0: name, index } of unit.body.matchAll(PATH)) {
    const file = names.get(name);
    if (file) addTo(starts, file, index);
  }
  if (starts.size === 0) return [];
  const comesTo = waysIn({ ...unit, code: unit.body });
  return [...starts].filter(([, at]) => comesTo(at)).map(([file]) => file);
}
