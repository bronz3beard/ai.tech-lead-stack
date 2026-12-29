/**
 * Which files ask the function that makes an AI call, or a function that asks
 * that one, and so on, in the languages that are not parsed. A file that only
 * names something else beside the call asks nothing. A method counts only on a
 * value that is surely of its class: on a value of an interface, or of a type
 * that is not known, the same name may be the method of a fake. Read with text
 * patterns, so a doubt is a no. Pure.
 */
import { getsNothing, type Stop, stopsOf } from './language-empty';
import { numberOfName, once } from './language-expressions';
import { PATH, type Unit } from './language-links';
import type { Find } from './language-sizes';
import { codeIn } from './language-statements';
import {
  type Around,
  type Helpers,
  textsAround,
  type Ways,
  waysIn,
} from './language-ways';

/** Something that leads to the call. */
interface Lead {
  file: string;
  /** The class, module or receiver that it belongs to; '' without one. */
  type: string;
  /** '' for what runs when an object is made. */
  name: string;
  /** A constant or a field, such as the address of the model. */
  isValue: boolean;
  /** Its type is an interface: another class may stand behind it. */
  isOpen: boolean;
}
type Class = Pick<Lead, 'file' | 'type'>;
/** A function that gives back an object of a class. */
type Maker = Pick<Lead, 'file' | 'name'>;
/** Where a lead is asked. `isGiven`: on an object that the code gets from
 * outside, so a test may give one of a class that is made from it. */
interface Ask {
  at: number;
  isGiven: boolean;
  /** A constant that is only named does not run. */
  isRun: boolean;
}
/** A dotted name in the code. */
interface Name {
  at: number;
  words: string[];
  /** The other file that it surely leads to. */
  to: string | undefined;
}

/** More of them no person wrote. */
const MAX_LEADS = 200;
/** One function asks no more often for one thing. */
const MAX_ASKS = 20;
const MAX_NAMES = 2_000;
const MAX_VALUES = 50;
/** What is in brackets is not longer. */
const MAX_TEXT = 4_000;

/** `@GetMapping("/ask")`, `[HttpGet]`, `#[async_trait]` before what they mark. */
const MARKS =
  /^\s*(?:(?:@[\w.]+(?:\([^()]*(?:\([^()]*\)[^()]*)*\))?|#?\[[^\]]*\])\s*)+/;
const withoutMarks = (text: string) =>
  text.slice(0, MAX_TEXT).replace(MARKS, ' ');
/** A class or a module; `impl … for Asker<C>` has its name last. */
const TYPE =
  /^\s*(?:[a-z]+(?:\(\w+\))?\s+)*?(class|object|interface|trait|protocol|extension|module|defmodule|struct|enum|record|actor|mixin|impl)\b(?!\s*=)([\s\S]*)$/;
const lastWord = (name: string) => name.slice(name.lastIndexOf('.') + 1);
function typeIn(marked: string) {
  const text = withoutMarks(marked);
  const [, kind, rest] = TYPE.exec(text) ?? [];
  if (!kind) return null;
  const plain = rest
    .split(/<[^<>]*>/)
    .join('')
    .split(/<[^<>]*>/)
    .join('');
  const name = (
    kind === 'impl'
      ? /([\w.]+)\s*(?:\bwhere\b[\s\S]*)?$/
      : /^\s*(?:(?:class|struct)\s+)?([\w.]+)/
  ).exec(plain)?.[1];
  return {
    // `companion object` belongs to the class around it.
    name: name ? lastWord(name) : '',
    isOpen:
      /^(?:interface|trait|protocol|mixin)$/.test(kind) ||
      /\babstract\b/.test(text.slice(0, text.indexOf(kind))),
  };
}

/** Languages in which a method starts with its type: `String ask(`. */
const TYPE_FIRST = /\.(?:java|cs|dart)$/;
const NAMED_BY_WORD =
  /\b(?:func|fun|fn|defp?|function)\s+(?:\([^()]*\)\s*)?(?:<[^<>]*>\s*)?(?:[\w<>?]+\.)?(\w+)/;
const NAMED_BY_TYPE =
  /^[^=(]*?(?<!\b(?:return|await|new|throw))\s+(\w+)\s*(?:<[^<>]*>\s*)?\(/;
const MAKES_OBJECT = /^(?:__construct|initialize)$/;
const MAKES_THIS = /^\s*(?:[a-z]+\s+)*(?:init|constructor)\b/;

/** What a place stands in, as something that leads on. */
function leadAt(file: string, around: Around): Lead | null {
  const { within } = around;
  if (around.own === null) return null;
  const own = withoutMarks(around.own);
  const type = within.map(typeIn).find((t) => t?.name);
  const receiver = /^\s*func\s*\(\s*(?:\w+\s+)?\*?(\w+)[^()]*\)/.exec(own)?.[1];
  const at = {
    file,
    type: receiver ?? type?.name ?? '',
    isOpen: type?.isOpen ?? false,
    isValue: false,
  };
  if (MAKES_THIS.test(own)) return { ...at, name: '' };
  const name =
    NAMED_BY_WORD.exec(own)?.[1] ??
    (TYPE_FIRST.test(file) ? NAMED_BY_TYPE.exec(` ${own}`)?.[1] : undefined);
  if (name)
    return {
      ...at,
      name: name === at.type || MAKES_OBJECT.test(name) ? '' : name,
    };
  const value =
    // Elixir: `@url "https://…"`.
    (/\.exs?$/.test(file) ? /^\s*@(\w+)\s/.exec(around.own)?.[1] : undefined) ??
    /(\w+)\s*(?::[^=]*)?(?::=|(?<![=!<>])=(?![=~]))/.exec(own)?.[1] ??
    /(\w+)\s*$/.exec(own)?.[1];
  return value ? { ...at, name: value, isValue: true } : null;
}

function matchAt(pattern: RegExp, code: string, from: number) {
  pattern.lastIndex = from;
  return pattern.exec(code);
}
/** Where the bracket that opens at `from` closes; -1 when it is not near. */
function closing(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < Math.min(code.length, from + MAX_TEXT); i++)
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth === 0) return i;
  return -1;
}
/** Where the round bracket around a place opens; -1 without one. */
function opening(code: string, from: number): number {
  let depth = 0;
  for (let i = from - 1; i >= Math.max(0, from - MAX_TEXT); i--)
    if (')]}'.includes(code[i])) depth++;
    else if ('([{'.includes(code[i])) {
      if (depth-- === 0) return code[i] === '(' ? i : -1;
    } else if (code[i] === ';' && depth === 0) return -1;
  return -1;
}
/** The text before a place, as far as the start of a statement can be. */
const textBefore = (code: string, at: number) =>
  code.slice(Math.max(0, at - 300), at);

const GENERICS =
  /<[^<>()=;]{0,200}(?:<[^<>()=;]{0,200}>[^<>()=;]{0,200}){0,9}>/y;
/** Languages that call without brackets. */
const NO_BRACKETS = /\.(?:rb|exs?)$/;
/** Whether the name that ends at `from` is called there: `ask(`, `ask<T>(`. */
function isCalled({ file, body }: Unit, from: number): boolean {
  if (NO_BRACKETS.test(file))
    return (
      !matchAt(/[?!]?[ \t]*(?:=(?![=~])|:(?!:)|\/\d)/y, body, from) ||
      // `Enum.each(cities, &Shop.Plan.plan/1)`
      (!!matchAt(/\/\d/y, body, from) &&
        /&[\w.]+$/.test(body.slice(Math.max(0, from - 200), from)))
    );
  const generics = matchAt(GENERICS, body, from)?.[0].length ?? 0;
  return !!matchAt(/\s*\(/y, body, from + generics);
}
/** Words before a name that are no type. */
const NO_TYPE = new Set(
  'return new final readonly private public protected static var val let late const required abstract virtual sealed async internal override extends implements with on throws where in is as not and or case else await yield throw echo print'.split(
    ' '
  )
);
const isType = (word: string | undefined) => !!word && !NO_TYPE.has(word);
/** `func Ask(`, `fun <T> ask(`, `String? ask(`, `class Asker(`: the name behind
 * this text is declared there, but not in `loud ? ask(` or `-> ask(`. */
const isDeclared = (file: string, text: string) =>
  /\b(?:func|fun|fn|defp?|function|class|object|record|struct|enum|actor|module|impl|extension)\s+(?:\([^()]*\)\s*|<[^<>]*>\s*|[\w<>?]+\.)?$/.test(
    text
  ) ||
  (TYPE_FIRST.test(file) &&
    isType(/(\w+|\]|(?<!\s)\?|(?<![=-])>)\s+$/.exec(text)?.[1]));
/** `ask := New(client).Ask`: a method that is kept, to be called later. */
const isKept = (code: string, from: number) =>
  !!matchAt(/[ \t]*(?:\n|;|$)/y, code, from);
/** `ask(q)`, `ask.call(q)`, `ask.(q)`: a function in a constant is called. */
const isRunAt = (code: string, from: number) =>
  !!matchAt(/\s*(?:\(|\.\s*(?:\(|(?:call|Invoke|invoke)\b))/y, code, from);

/** Java: an object with a body is of a class of its own, as in
 * `new Asker(c) { … }`. */
const isOwnClass = ({ file, body }: Unit, from: number) => {
  if (!/\.(?:java|scala)$/.test(file)) return false;
  const open = matchAt(/\s*(?=\()/y, body, from);
  const end = open ? closing(body, from + open[0].length) : -1;
  return end >= 0 && !!matchAt(/\s*\{/y, body, end + 1);
};
/** `app(Asker::class)`: a container gives an object of the class that ends at
 * `from`, or one that a test put there. */
const FROM_CONTAINER = /[$\w.()]*\b(?:app|resolve|make|get)\s*\(\s*[\w.]*$/;
const isFromContainer = (body: string, from: number) =>
  FROM_CONTAINER.test(textBefore(body, from)) &&
  !!matchAt(/\.class\s*\)/y, body, from);
/** Goes on from the name of a class to the end of `name`, where that is asked
 * of its object or of itself: `Asker(c).ask(`, `Asker.new.ask`, `(new Asker())->ask(`,
 * `Asker{c}.Ask(`, `Asker.builder().build().ask(`. */
function askedOn({
  unit: { body, language },
  from,
  name,
}: {
  unit: Unit;
  from: number;
  name: string;
}): { end: number; isGiven: boolean } | null {
  // An object with a body is of another class: `new Asker() { … }` in Java.
  const hasFields = /^(?:go|rust|dotnet)$/.test(language);
  let i = from;
  let isGiven = false;
  for (let steps = 0; steps < 40; steps++) {
    i += matchAt(/[\s?!]*/y, body, i)![0].length;
    const sign = body[i];
    if (sign === '.') {
      const word = matchAt(/\.\s*(\w+)/y, body, i);
      if (!word) return null;
      i += word[0].length;
      if (word[1] === name) return { end: i, isGiven };
      continue;
    }
    if (sign === '<') {
      const length = matchAt(GENERICS, body, i)?.[0].length;
      if (!length) return null;
      i += length;
    } else if (sign === '(' || sign === '[' || (sign === '{' && hasFields)) {
      const end = closing(body, i);
      if (end < 0) return null;
      i = end + 1;
    } else if (sign === ')') {
      const open = opening(body, i);
      const word = /(\w+)\s*$/.exec(textBefore(body, open))?.[1];
      const by = word && isType(word) ? word : '';
      // What another function makes of it is not known.
      const isFound = isFromContainer(body, from);
      if (open < 0 || (by && !isFound)) return null;
      isGiven ||= isFound;
      i++;
    } else return null;
  }
  return null;
}

/** What may stand between a value and the class of what it gets. */
const MADE_BY =
  '(?:(?:new|await|const|lazy|try[!?]?)(?![\\w])\\s*|[&*({]\\s*)*';
/** `asker =`, `asker, err :=`, `asker: Asker =`, `@asker ||=` */
const GETS =
  '(?:\\s*,\\s*\\w+)?\\s*(?::\\s*[^=:;(){}\\n]{1,99})?(?::=|\\|\\|=|\\?\\?=|(?<![=!<>:+*/|&?.-])=(?![=>~]))\\s*';
/** The value that gets an object of the class that stands behind this text. */
const IS_SET = new RegExp(`(\\w+)${GETS}${MADE_BY}$`);
/** One that is made when it is first asked for: `let(:asker) { … }` in Ruby. */
const IS_LAZY =
  /(\w+)\s*(?::\s*[^=\n]{1,99})?\s+by\s+lazy\s*(?:\([^()]*\)\s*)?\{\s*$|\b(?:let!?|subject)\s*\(\s*:(\w+)\s*\)\s*(?:\{|do\b)\s*$|\b(subject)\s*(?:\{|do\b)\s*$/;

const wordsIn = (text: string): string[] => text.match(/\w+/g) ?? [];
/** The types that a file says a value has, with where it says so. */
function typesOf({ file, body, language }: Unit, name: string) {
  const form =
    language === 'go'
      ? `(?<![\\w.])${name}[ \\t]+([*\\[\\]\\w.]+)[ \\t]*(?=[,;)}\\n\`]|$)`
      : /\.(?:java|cs|dart|php)$/.test(file)
        ? `([\\w.]+(?:<[^<>\\n]{0,99}>)?)[?]?\\s+[$]?${name}\\s*(?=[;,)=:{]|$)`
        : `(?<![\\w.])${name}\\s*:\\s*([^,;=(){}\\n]{1,200})`;
  return [...body.matchAll(new RegExp(form, 'g'))]
    .map((m) => ({ at: m.index, words: wordsIn(m[1]) }))
    .filter(
      ({ words }) =>
        isType(words[0]) &&
        // `asker: fake` gives a value and says no type.
        (language === 'go' || words.some((w) => /^[A-Z]/.test(w)))
    );
}

/** Languages in which a value of a class is never of another one. */
const HAS_NO_HEIRS = new Set(['go', 'rust']);
/** `this.ask(`, `self.ask(`, `static::ask(` */
const SELF = /(?:\bthis|\b[sS]elf|\bstatic|\$this)\s*[?!]*\s*\.\s*$/;
/** Classes whose methods call each other by their names alone. */
const NAMES_OWN = new Set(['jvm', 'dotnet', 'swift', 'dart', 'ruby', 'elixir']);

/** The values that are of the type that stands from `at` to `end`. */
function typedAt({ file, body, language }: Unit, at: number, end: number) {
  const text = textBefore(body, at);
  const form =
    language === 'go'
      ? /(\w+)[ \t]+[*[\]]*$/.exec(text)
      : /\.(?:java|cs|dart|php)$/.test(file)
        ? matchAt(/(?:<[^<>\n]{0,99}>)?[?]?\s+[$]?(\w+)/y, body, end)
        : /(\w+)\s*:\s*[^:;=(){},\n]{0,99}$/.exec(text);
  return form?.[1];
}

/** `func New(`, `pub fn new(`, `private fun setup(` */
const DECLARED =
  /^[ \t]*(?:pub(?:\([^()]*\))?\s+|\w+\s+){0,3}(?:func|fun|fn)\s+(\w+)\s*(?:<[^<>]*>)?(?=\()/gm;

/** One file, read once for all calls: where it asks a lead. */
function askingIn(unit: Unit, through: ReadonlyMap<string, string>) {
  const { file, body, language } = unit;
  const around = textsAround({ ...unit, code: body });
  const names = new Map<string, Name[]>();
  const addName = (at: number, name: string) => {
    const own = { at, words: name.split('.'), to: through.get(name) };
    for (const word of new Set(own.words)) {
      const list = names.get(word);
      if (list) list.push(own);
      else names.set(word, [own]);
    }
  };
  for (const { 0: name, index } of body.matchAll(PATH)) addName(index, name);
  // `$this->ask()`, `@url`: these are no names for `PATH`.
  if (language === 'php')
    for (const m of body.matchAll(/(?<=\$)this\.\w+/g)) addName(m.index, m[0]);
  if (language === 'elixir')
    for (const m of body.matchAll(/@(\w+)/g)) addName(m.index + 1, m[1]);
  /** The names in the code with this word that surely, or in the file of the
   * lead itself, stand for what is there. */
  const namesOf = (word: string, home: string) => {
    const all = names.get(word) ?? [];
    return all.length > MAX_NAMES
      ? []
      : all.filter(
          (n) =>
            (n.to === home || (n.to === undefined && file === home)) &&
            !isDeclared(file, textBefore(body, n.at))
        );
  };
  /** Where the name of a class ends, and where the whole name starts. */
  const classesOf = ({ file: home, type }: Class, makers: readonly Maker[]) => [
    ...namesOf(type, home).map(({ at, words }) => {
      const above = words.slice(0, words.indexOf(type) + 1);
      return { at, end: at + above.join('.').length };
    }),
    ...makers.flatMap((maker) =>
      namesOf(maker.name, maker.file)
        .map(({ at, words, to }) => {
          const above = words.slice(0, words.indexOf(maker.name));
          const end = at + [...above, maker.name].join('.').length;
          return { at, end, above, to };
        })
        .filter(
          // Not that of another object: `other.setup()`.
          ({ end, above, to }) =>
            isCalled(unit, end) &&
            (to || !above.length || SELF.test(`${above.at(-1)}.`))
        )
    ),
    // `describe Asker do … described_class.new`
    ...(language === 'ruby' &&
    namesOf(type, home).some((n) =>
      /\bdescribe[ \t(]+$/.test(textBefore(body, n.at))
    )
      ? (names.get('described_class') ?? []).map(({ at }) => ({
          at,
          end: at + 'described_class'.length,
        }))
      : []),
  ];

  /** Whether each place that says the type of a value says this one. */
  const isOf = (type: string, name = '') => {
    const types = name ? typesOf(unit, name) : [];
    return types.length > 0 && types.every((t) => t.words.includes(type));
  };
  /** How a value gets its object, by all that the file says of its name:
   * `made` here, or only `given`; null when it may be of another class. */
  const sourceOf = ({
    name,
    type,
    made,
    isLazy,
  }: {
    name: string;
    type: string;
    /** Where objects of the class are made. */
    made: ReadonlyMap<number, 'made' | 'given'>;
    isLazy: boolean;
  }): 'made' | 'given' | null => {
    const types = typesOf(unit, name);
    const isTyped = types.some((t) => t.words.includes(type));
    const isParameter = types.some((t) => opening(body, t.at) >= 0);
    if (isParameter && !types.every((t) => t.words.includes(type))) return null;
    // Mockito and MockK make a real object of it, and give it their mocks.
    let isMade =
      isLazy ||
      types.some((t) =>
        /@InjectMock(?:s|Ks)\b[^;{}()]*$/.test(textBefore(body, t.at))
      );
    let isGiven = isTyped && isParameter;
    let isFound = false;
    const sets = new RegExp(`(?<!\\w)${name}${GETS}(${MADE_BY})`, 'g');
    for (const m of body.matchAll(sets)) {
      const from = m.index + m[0].length;
      // A default, or an argument with a name.
      if (opening(body, m.index) >= 0) isGiven = true;
      else if (made.get(from) === 'given') isFound = true;
      else if (made.has(from)) isMade = true;
      // C#: `private readonly Asker _asker = new(new Client());`
      else if (/=\s*new\s*\(/.test(m[0]) && isOf(type, name)) isMade = true;
      else if (
        isOf(type, matchAt(/[$@]?(\w+)(?!\w|\s*[(.])/y, body, from)?.[1])
      )
        isGiven = true;
      else if (!matchAt(/(?:null|nil|None)\b/y, body, from)) return null;
    }
    if (isGiven && !isTyped) return null;
    if (isGiven || isFound) return 'given';
    return isMade ? 'made' : isTyped ? 'given' : null;
  };
  /** The values of the file that hold an object of a class. */
  const valuesOf = (
    classes: readonly { at: number; end: number }[],
    type: string
  ) => {
    const made = new Map<number, 'made' | 'given'>();
    const lazy = new Set<string>();
    const found = new Set<string>();
    for (const { at, end } of classes) {
      let text = textBefore(body, at);
      if (isFromContainer(body, end)) {
        const by = FROM_CONTAINER.exec(text)![0];
        text = text.slice(0, -by.length);
        made.set(at - by.length, 'given');
      } else made.set(at, 'made');
      const isLazy = IS_LAZY.exec(text)?.slice(1).find(Boolean);
      if (isLazy) lazy.add(isLazy);
      for (const name of [
        isLazy,
        IS_SET.exec(text)?.[1],
        typedAt(unit, at, end),
      ])
        if (name) found.add(name);
    }
    const values = new Map<string, 'made' | 'given'>();
    for (const name of [...found].slice(0, MAX_VALUES)) {
      const source = sourceOf({ name, type, made, isLazy: lazy.has(name) });
      if (source) values.set(name, source);
    }
    return values;
  };
  /** Where `.name` is asked on a value of the file, and not on that of another
   * object, as in `other.asker.ask(`. */
  const askedOnValue = (value: string, name: string) =>
    [
      ...body.matchAll(
        new RegExp(
          `(?<!\\w)${value}\\b(?:\\(\\))?[\\s?!]*\\.\\s*${name}(?!\\w)`,
          'g'
        )
      ),
    ]
      .filter((m) => {
        const text = textBefore(body, m.index);
        const holder = /(\w+)\s*[?!]*\s*\.\s*$/.exec(text)?.[1];
        const receiver = /^\s*func\s*\(\s*(\w+)\s/.exec(
          around(m.index)?.own ?? ''
        )?.[1];
        return !holder || SELF.test(text) || holder === receiver;
      })
      .map((m) => m.index + m[0].length);

  /** Whether a place is in the class of a lead. */
  const isIn = ({ file: home, type }: Lead, at: number) => {
    const place = around(at);
    return (
      !!place &&
      leadAt(file, place)?.type === type &&
      (file === home || (names.get(type) ?? []).some((n) => n.to === home))
    );
  };
  /** Where the class of a lead asks it by itself. */
  const onItself = (lead: Lead) =>
    (names.get(lead.name) ?? [])
      .slice(0, MAX_NAMES)
      .flatMap(({ at, words }) => {
        const end = at + words.join('.').length;
        if (words.at(-1) !== lead.name || words.length > 2) return [];
        const text = textBefore(body, end - lead.name.length);
        const receiver = /^\s*func\s*\(\s*(\w+)\s/.exec(
          around(at)?.own ?? ''
        )?.[1];
        const isOwn =
          words.length === 2
            ? SELF.test(text) || words[0] === receiver
            : NAMES_OWN.has(language) || lead.isValue;
        return isOwn && !isDeclared(file, text) && isIn(lead, at) ? [end] : [];
      });

  const asksOf = (lead: Lead, makers: readonly Maker[]): Ask[] => {
    const { file: home, type, name, isValue, isOpen } = lead;
    /** By where its name ends. */
    const asked = (ends: readonly number[], isGiven = false) =>
      ends
        .filter((end) => isValue || isCalled(unit, end) || isKept(body, end))
        .map((end) => ({
          at: end - name.length,
          isGiven,
          isRun: !isValue || isRunAt(body, end),
        }));
    const endOf = ({ at, words }: Name) => at + words.join('.').length;
    if (!type)
      return asked(
        namesOf(name, home)
          .filter(
            (n) =>
              n.words.at(-1) === name && (n.to === home || n.words.length === 1)
          )
          .map(endOf)
      );
    const classes = classesOf(lead, isOpen ? [] : makers).filter(
      ({ end }) => !isOwnClass(unit, end)
    );
    if (!name)
      return classes
        .filter(({ end }) => matchAt(/\s*[({]|\s*<|\.new\b/y, body, end))
        .map(({ at }) => ({ at, isGiven: false, isRun: true }));
    // `import static shop.Ask.ask;`
    const imported = unit.imports.get(name)?.endsWith(`${type}.${name}`)
      ? (names.get(name) ?? []).filter(
          (n) => n.words.length === 1 && n.to === home
        )
      : [];
    const asks = asked([...onItself(lead), ...imported.map(endOf)]);
    for (const { end } of classes) {
      const found = askedOn({ unit, from: end, name });
      if (found) asks.push(...asked([found.end], found.isGiven));
    }
    if (isOpen) return asks;
    for (const [value, source] of valuesOf(classes, type))
      asks.push(...asked(askedOnValue(value, name), source === 'given'));
    return asks;
  };
  /** The functions of the file that give back an object of a class: they say
   * that type, or they return what they make of it. */
  const makersOf = (lead: Class): Maker[] => {
    const makers: string[] = [];
    if (HAS_NO_HEIRS.has(language) || file === lead.file)
      for (const m of body.matchAll(DECLARED)) {
        const end = closing(body, m.index + m[0].length);
        const result = /^[^{=\n]*/.exec(body.slice(end + 1, end + 300))![0];
        if (end >= 0 && wordsIn(result).includes(lead.type)) makers.push(m[1]);
      }
    for (const { at } of classesOf(lead, [])) {
      const place = around(at);
      const isReturned =
        /\breturn\s+(?:(?:new|await|const)\s+)*$/.test(textBefore(body, at)) ||
        // `fun setup() = Asker(c)`, `Asker setup() => new Asker(c)`
        (place?.near === place?.own &&
          /=>?\s*(?:(?:new|await|const)\s+)*$/.test(textBefore(body, at))) ||
        // Ruby gives back what stands last.
        (language === 'ruby' && !!matchAt(/[^\n]*\n\s*end\b/y, body, at));
      const maker = isReturned && place && leadAt(file, place);
      if (maker && maker.name && !maker.isValue) makers.push(maker.name);
    }
    return makers.map((name) => ({ file, name }));
  };
  /** Whether it names a class in another way than to make an object of it: a
   * test may have a class that is made from it, or a mock. */
  const mayFake = (lead: Class): boolean => {
    const classes = classesOf(lead, []);
    const values = valuesOf(classes, lead.type);
    const makers = makersOf(lead).map((m) => m.name);
    return classes.some(({ at, end }) => {
      if (isOwnClass(unit, end)) return true;
      const isHeir = /(?:\b(?:extends|implements|with)|[:<])\s*$/.test(
        textBefore(body, at)
      );
      const isMade =
        !isHeir &&
        (!!matchAt(/\s*\(|\.(?!class\b)\w/y, body, end) ||
          isFromContainer(body, end));
      const value = typedAt(unit, at, end) ?? '';
      return !isMade && values.get(value) !== 'made' && !makers.includes(value);
    });
  };
  /** Whether it may put something else in the place of a function: by a new
   * value, `complete = func…`, or in Ruby and Elixir by its name, as in
   * `allow(asker).to receive(:ask)` and `with_mock Asker, ask: fn …`. */
  const mayReplace = ({ name, isValue }: Lead) =>
    isValue
      ? new RegExp(`(?<!\\w)${name}\\s*=(?![=>~])`).test(body)
      : name !== '' &&
        NO_BRACKETS.test(file) &&
        /receive|stub|double|mock|patch|any_instance|define_method|\bexpect\(\w+(?:\.\w+)*,/i.test(
          body
        ) &&
        new RegExp(`(?<![\\w:]):${name}\\b|\\b${name}:(?!:)`).test(body);
  return { asksOf, mayFake, makersOf, mayReplace, around };
}

/** Where each sign of the body stands in the code. Both have the same lines, but
 * `::`, `->` and `&.` are one sign in the body. */
function placesOf({ body, lexed: { code } }: Unit): number[] {
  const out: number[] = [];
  let at = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\n') at = code.indexOf('\n', at);
    out.push(at);
    const long =
      body[i] === '.' && /^(?:::|\??->|&\.)/.exec(code.slice(at, at + 3));
    at += long ? long[0].length : 1;
  }
  return out;
}
/** Where a file asks something that leads to the call. */
export interface AskedAt {
  file: string;
  /** In the code of the file. */
  at: number;
  lead: Lead;
}
/** One on the way from the call to a test. */
interface Step {
  lead: Lead;
  /** The classes whose object was given on the way to it. */
  given: readonly Class[];
  /** The functions before it. */
  way: readonly Lead[];
  /** The parameters that may end it before the call when they are empty, or
   * have some length. */
  stops: readonly Stop[];
}
/** For an AI call: the files that ask for it, and the tests among them that
 * surely come to where they do. */
export function asksIn({
  units,
  through,
  users,
  isForTests,
  helpers,
}: {
  /** Those of one language. */
  units: readonly Unit[];
  /** From `linksOf`. */
  through: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** The files that surely use a file. */
  users: ReadonlyMap<string, readonly string[]>;
  isForTests: (unit: Unit) => boolean;
  helpers: Helpers;
}) {
  const byFile = new Map(units.map((u) => [u.file, u]));
  const readers = new Map<Unit, ReturnType<typeof askingIn>>();
  const readerOf = (unit: Unit) => {
    const reader =
      readers.get(unit) ??
      askingIn(unit, through.get(unit.file) ?? new Map<string, string>());
    readers.set(unit, reader);
    return reader;
  };
  const ways = new Map<Unit, Ways>();
  const waysOf = (unit: Unit) => {
    const own = ways.get(unit) ?? waysIn({ ...unit, code: unit.body }, helpers);
    ways.set(unit, own);
    return own;
  };
  const places = new Map<Unit, readonly number[]>();
  const placeOf = (unit: Unit, at: number) => {
    const own = places.get(unit) ?? placesOf(unit);
    places.set(unit, own);
    return own[at];
  };
  const tests = units.filter(isForTests);
  /** By its name: the functions of the product. */
  const named = new Map<string, ReturnType<Find>>();
  const find: Find = (name) => {
    const known =
      named.get(name) ??
      units.flatMap((unit) => {
        const isIn = unit.lexed.code.includes(name) && !isForTests(unit);
        const code = isIn ? codeIn(unit) : null;
        return (code?.named.get(name) ?? []).map((fn) => ({ code: code!, fn }));
      });
    named.set(name, known);
    return known;
  };
  /** The number that a name stands for: in its own file, or else in all of the
   * product. A test may set it to another. */
  const numberOf = once((code, name) => {
    const own = numberOfName(code, name);
    const inOthers = () =>
      units.flatMap((unit) => {
        const isIn = unit.lexed.code.includes(name) && !isForTests(unit);
        const code = isIn ? codeIn(unit) : null;
        return code ? (numberOfName(code, name) ?? []) : [];
      });
    const numbers = new Set(own === undefined ? inOthers() : [own]);
    const set = new RegExp(`(?<!\\w)${name}["']?\\s*[:=,](?![=:])`);
    const isSet = tests.some((u) => set.test(u.lexed.uncommented));
    return isSet || numbers.size !== 1 ? undefined : [...numbers][0];
  });
  const fakes = new Map<string, boolean>();
  const mayBeFaked = (given: Class): boolean => {
    const key = `${given.file} ${given.type}`;
    const known =
      fakes.get(key) ?? tests.some((u) => readerOf(u).mayFake(given));
    fakes.set(key, known);
    return known;
  };

  const made = new Map<string, readonly Maker[]>();
  const makersOf = (lead: Class, files: ReadonlySet<string>) => {
    const key = `${lead.file} ${lead.type}`;
    const known =
      made.get(key) ??
      [...files].flatMap((f) => {
        const unit = byFile.get(f);
        return unit ? readerOf(unit).makersOf(lead) : [];
      });
    made.set(key, known);
    return known;
  };

  return ({ file, line }: { file: string; line: number }) => {
    const asking = new Set<string>();
    const coming = new Set<string>();
    const asks: AskedAt[] = [];
    /** The tests that ask with nothing but an empty value, or a text too short
     * or too long, and the others. */
    const ending = new Set<string>();
    const going = new Set<string>();
    const endsBefore = (from: string) => ending.has(from) && !going.has(from);
    const own = byFile.get(file);
    const result = { asking, coming, asks, endsBefore };
    if (!own) return { ...result, getsNothingAt: () => false };
    let start = 0;
    for (let n = 1; n < line; n++) start = own.body.indexOf('\n', start) + 1;
    const next = own.body.indexOf('\n', start);
    const place = readerOf(own).around(
      next < 0 ? own.body.length : Math.max(start, next - 1)
    );
    const first = place && leadAt(file, place);
    const at = placeOf(own, start + own.body.slice(start).search(/\S/));
    /** The ways to the call from each of them, and how often it asks. */
    const seen = new Map<string, { ways: Step[]; asks: number }>();
    const queue: Step[] = [];
    const add = (step: Omit<Step, 'stops'>, stopsNow: () => Step['stops']) => {
      const { lead, given } = step;
      const key = [lead.file, lead.type, lead.name].join(' ');
      const known = seen.get(key) ?? { ways: [], asks: 0 };
      seen.set(key, known);
      known.asks++;
      /** Whether a test that comes to the call on this way does so already. */
      const isKnown = (stops: readonly Stop[]) =>
        known.ways.some(
          (way) =>
            (given.length > 0 || way.given.length === 0) &&
            way.stops.every((a) =>
              stops.some(
                (b) =>
                  a.index === b.index &&
                  a.kind === b.kind &&
                  a.without?.join() === b.without?.join()
              )
            )
        );
      if (known.asks > MAX_ASKS || isKnown([])) return;
      const next = { ...step, stops: stopsNow() };
      if (isKnown(next.stops)) return;
      known.ways.push(next);
      queue.push(next);
    };
    const stops = stopsOf({ code: codeIn(own), at, find, numberOf });
    if (first) add({ lead: first, given: [], way: [] }, () => stops);
    /** Whether a call beside it, in the same file, gets only an empty value. */
    const getsNothingAt = (unit: Unit, at: number) =>
      getsNothing({ code: codeIn(unit), at, name: first?.name ?? '', stops });
    for (const step of queue) {
      const { lead, given, way: before, stops } = step;
      if (seen.size > MAX_LEADS)
        return { ...result, coming: new Set<string>(), getsNothingAt };
      const files = new Set([lead.file, ...(users.get(lead.file) ?? [])]);
      const makers = lead.type ? makersOf(lead, files) : [];
      for (const from of files) {
        const unit = byFile.get(from);
        if (!unit) continue;
        const reader = readerOf(unit);
        const isTest = isForTests(unit);
        const hasHeirs = !HAS_NO_HEIRS.has(unit.language);
        for (const ask of reader.asksOf(lead, makers)) {
          const all = ask.isGiven && hasHeirs ? [...given, lead] : given;
          if (ask.isRun) {
            asking.add(from);
            asks.push({ file: from, at: placeOf(unit, ask.at), lead });
          }
          // An address that is only named is no function.
          const way = ask.isRun ? [...before, lead] : before;
          const asked = { code: codeIn(unit), at: placeOf(unit, ask.at) };
          const isNothing =
            isTest && getsNothing({ ...asked, name: lead.name, stops });
          if (isTest) (isNothing ? ending : going).add(from);
          const isSure =
            !isTest ||
            (ask.isRun &&
              !isNothing &&
              !all.some(mayBeFaked) &&
              !way.some(reader.mayReplace) &&
              waysOf(unit).comesTo([ask.at]));
          if (!isSure) continue;
          if (isTest) coming.add(from);
          const around = reader.around(ask.at);
          const next = around && leadAt(from, around);
          if (!next) continue;
          add({ lead: next, given: all, way }, () =>
            stopsOf({
              ...asked,
              next: { name: lead.name, stops },
              find,
              numberOf,
            })
          );
        }
      }
    }
    return { ...result, getsNothingAt };
  };
}
