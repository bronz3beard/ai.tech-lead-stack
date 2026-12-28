/**
 * The functions, classes and values of a Python repository, and what a name in
 * one of them stands for. Pure.
 */
import type { Lexed } from './lex';
import { type Block, type Line, stringsIn } from './python-blocks';
import type { Bound } from './python-imports';
import { IMPORT, setBy } from './python-names';
import { type Use, usesIn, withoutTypes } from './python-uses';

export interface ReadFile {
  lexed: Lexed;
  blocks: readonly Block[];
  bound: readonly Bound[];
}
/** A function, a class, a value with a name at the top of a file, or the other
 * statements there. */
export interface Part {
  file: string;
  name: string;
  kind: Block['kind'] | 'value';
  /** Its own block; for a value that of the file. */
  block: Block;
  lines: Line[];
}
interface Named {
  parts: Part[];
  /** The files that a name may stand for as a whole. */
  modules: string[];
}
interface Names {
  /** By the block that each part is in. */
  inside: Map<Block, Map<string, Part[]>>;
  partOf: Map<Block, Part>;
  /** The statements at the top that give nothing a name, and all of them. */
  top: Part;
  whole: Part;
}

/** Before the text of an f-string. */
const FILLED = /[fF][a-zA-Z]?(["'])(?:\1\1)?$/;
/** A longer way from a name to what it stands for no person wrote. */
const MAX_DEPTH = 50;

/** The result for each key, worked out once. */
export function oncePer<K, V>(compute: (key: K) => V) {
  const done = new Map<K, V>();
  return (key: K): V => {
    if (!done.has(key)) done.set(key, compute(key));
    return done.get(key)!;
  };
}
export function addTo<K, V>(lists: Map<K, V[]>, key: K, value: V) {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

function namesOf(file: string, { blocks }: ReadFile): Names {
  const [root] = blocks;
  const inside: Names['inside'] = new Map(blocks.map((b) => [b, new Map()]));
  const partOf: Names['partOf'] = new Map();
  const values = new Map<string, Part>();
  const top: Part = { file, name: '', kind: 'file', block: root, lines: [] };
  const whole: Part = { ...top, lines: root.lines };
  for (const line of root.lines) {
    if (IMPORT.test(line.text)) continue;
    const given = setBy(line, root);
    if (given.length === 0) top.lines.push(line);
    for (const name of given)
      if (values.has(name)) values.get(name)!.lines.push(line);
      else
        values.set(name, {
          file,
          name,
          kind: 'value',
          block: root,
          lines: [line],
        });
  }
  // `app.include_router(router)` belongs to `app`.
  for (const line of top.lines)
    for (const word of new Set(line.text.match(/\b[A-Za-z_]\w*/g)))
      values.get(word)?.lines.push(line);
  for (const [name, part] of values) addTo(inside.get(root)!, name, part);
  for (const block of blocks.slice(1)) {
    const { name, kind, lines } = block;
    const part: Part = { file, name, kind, block, lines };
    partOf.set(block, part);
    addTo(inside.get(block.parent!)!, name, part);
  }
  return { inside, partOf, top, whole };
}

const OWN_NAMES =
  /\b(as|for|lambda|global|nonlocal)\s+\(?((?:\*{0,2}\w+)(?:\s*,\s*\*{0,2}\w+){0,20})/g;
const SETS = /^\s*(\w+(?:\s*,\s*\w+){0,20})\s*(?::[^=]{0,300})?=(?!=)/;
/** The names that a function gives to something of its own. */
function localsOf({ lines }: Block): Set<string> {
  const names = new Set<string>();
  const shared: string[] = [];
  for (const { text } of lines) {
    if (IMPORT.test(text)) continue;
    for (const name of withoutTypes(text).parameters) names.add(name);
    const given = [...text.matchAll(OWN_NAMES)];
    for (const [, how, list] of given) {
      const all = list.match(/\w+/g) ?? [];
      if (how === 'global' || how === 'nonlocal') shared.push(...all);
      else for (const name of all) names.add(name);
    }
    for (const [, name] of text.matchAll(/\b(\w+)\s{0,9}:=/g)) names.add(name);
    for (const name of SETS.exec(text)?.[1].match(/\w+/g) ?? [])
      names.add(name);
  }
  for (const name of shared) names.delete(name);
  return names;
}

export function pythonParts({
  files,
  loadedFor,
}: {
  files: ReadonlyMap<string, ReadFile>;
  /** The files whose names a file can use without naming them in an import. */
  loadedFor: (file: string) => readonly string[];
}) {
  const namesIn = oncePer((file: string) => namesOf(file, files.get(file)!));
  const boundIn = oncePer(
    (file: string) => new Map(files.get(file)!.bound.map((b) => [b.local, b]))
  );
  const localsIn = oncePer(localsOf);
  const partOf = (file: string, block: Block) =>
    namesIn(file).partOf.get(block);
  const inside = ({ file, block }: Part, name: string) =>
    namesIn(file).inside.get(block)?.get(name) ?? [];

  const known = new Map<string, Named>();
  /** What a name at the top of a file stands for. */
  const lookUp = (file: string, name: string, depth = 0): Named => {
    const key = `${file}#${name}`;
    const before = known.get(key);
    if (before) return before;
    const found: Named = { parts: [], modules: [] };
    // Files that import each other come back here.
    known.set(key, { parts: [], modules: [] });
    if (depth > MAX_DEPTH || !files.has(file)) return found;
    const take = ({ parts, modules }: Named) => {
      for (const part of parts) found.parts.push(part);
      for (const module of modules) found.modules.push(module);
    };
    const own = inside(namesIn(file).top, name);
    const bound = boundIn(file).get(name);
    take({ parts: own, modules: [] });
    for (const to of bound?.to ?? [])
      if (to.name !== null) take(lookUp(to.file, to.name, depth + 1));
      else if (files.has(to.file)) found.modules.push(to.file);
    if (own.length === 0 && !bound)
      for (const other of loadedFor(file)) {
        if (found.parts.length > 0) break;
        take(lookUp(other, name, depth + 1));
      }
    known.set(key, found);
    return found;
  };
  /** What a name in a part stands for; null for something of its own. */
  const resolve = ({ file, block }: Part, name: string): Named | null => {
    for (let b: Block | null = block; b?.parent; b = b.parent) {
      if (b.kind !== 'def') continue;
      const own = namesIn(file).inside.get(b)!.get(name);
      if (own) return { parts: own, modules: [] };
      if (localsIn(b).has(name)) return null;
    }
    return lookUp(file, name);
  };

  /** The parts that a use in a part names, and what it asks of them. */
  const partsFor = (part: Part, { root, chain }: Use) => {
    const named = root ? resolve(part, root) : null;
    const from = boundIn(part.file).get(root);
    // `asyncio.run(…)` asks nothing of a class here.
    const isOutside = named && from?.to.length === 0 && !from.isLost;
    if (isOutside) return { parts: [], chain: [], isLocal: false };
    for (const file of named?.modules ?? []) {
      // `import app.ask` gives only `app` a name: `app.ask.run()`.
      const place = file.replace(/(?:\/__init__)?\.py$/, '').split('/');
      const at = place.lastIndexOf(root) + 1;
      let next = 0;
      while (at > 0 && place[at + next] && place[at + next] === chain[next])
        next++;
      const { parts } = lookUp(file, chain[next] ?? '');
      if (parts.length > 0)
        return { parts, chain: chain.slice(next + 1), isLocal: false };
    }
    return { parts: named?.parts ?? [], chain, isLocal: !!root && !named };
  };

  /** The classes that a class extends. */
  const basesOf = oncePer((part: Part): Part[] => {
    const head = part.lines.find((l) => /^\s*class\b/.test(l.text))!;
    const from = head.text.indexOf('(');
    if (from < 0) return [];
    const around = { ...part, block: part.block.parent! };
    const text = `_${head.text.slice(from, head.text.lastIndexOf(')') + 1)}`;
    return usesIn({ text, isSure: false, isOwn: () => true })
      .flatMap((use) => partsFor(around, use).parts)
      .filter((p) => p.kind === 'class' && p !== part);
  });
  const members = new Map<Part, Map<string, Part[]>>();
  /** What runs when a class, or an object of it, is asked for a name. */
  const memberOf = (part: Part, name: string, depth = 0): Part[] => {
    const all = members.get(part) ?? new Map<string, Part[]>();
    members.set(part, all);
    const before = all.get(name);
    if (before || depth > MAX_DEPTH) return before ?? [];
    // Classes that extend each other come back here.
    all.set(name, []);
    const own = inside(part, name);
    const goesOn =
      own.length === 0 ||
      own.some((p) => p.lines.some((l) => /\bsuper\b/.test(l.text)));
    const found = new Set(own);
    for (const base of goesOn ? basesOf(part) : [])
      for (const p of memberOf(base, name, depth + 1)) found.add(p);
    all.set(name, [...found]);
    return all.get(name)!;
  };
  /** A class with all that it extends. */
  const familyOf = oncePer((part: Part): ReadonlySet<Part> => {
    const family = new Set([part]);
    for (const p of family) for (const base of basesOf(p)) family.add(base);
    return family;
  });
  /** The class whose method a part is, or is in. */
  const classAround = ({ file, block }: Part): Part | null => {
    let b: Block | null = block;
    while (b && b.kind !== 'class') b = b.parent;
    return (b && partOf(file, b)) ?? null;
  };

  return {
    partOf,
    topOf: (file: string) => namesIn(file).top,
    wholeOf: (file: string) => namesIn(file).whole,
    partsIn: (file: string) => [...namesIn(file).partOf.values()],
    /** The values, functions and classes in a part. */
    allInside: ({ file, block }: Part) =>
      [...(namesIn(file).inside.get(block)?.values() ?? [])].flat(),
    boundIn,
    lookUp,
    resolve,
    partsFor,
    memberOf,
    familyOf,
    classAround,
    textsIn: ({ file }: Part, line: Line) =>
      stringsIn(files.get(file)!.lexed, line),
    /** The code of a line with what fills its strings: `f"{ask(q)}!"`. */
    codeOf: ({ file }: Part, { at, text }: Line) => {
      let code = '';
      for (const s of stringsIn(files.get(file)!.lexed, { at, text })) {
        const from = s.at - at;
        if (!FILLED.test(text.slice(Math.max(0, from - 5), from))) continue;
        code += text.slice(code.length, from);
        code += s.text
          .replace(/\{\{|\}\}/g, '  ')
          .replace(
            /(\{[^{}]*\})|[^\n]/g,
            (_, filled?: string) => filled ?? ' '
          );
      }
      return code + text.slice(code.length);
    },
  };
}
