/**
 * Which function, class or value of a Python repository names which other one.
 * `sure` follows a name to what it is in its file; `maybe` also follows
 * `x.ask()` to every method with that name. Pure.
 */
import type { Lexed } from './lex';
import { type Block, codeOf, type Line, stringsIn } from './python-blocks';
import type { Bound } from './python-imports';

export interface NamedFile {
  lexed: Pick<Lexed, 'strings'>;
  blocks: readonly Block[];
  bound: readonly Bound[];
}
export interface PythonNames {
  sure: Map<string, string[]>;
  maybe: Map<string, string[]>;
  /** The lines behind each name: of a function, or the one that sets it. */
  lines: Map<string, Line[]>;
}
/** `ask` in a file; `WHOLE` for the file itself, `TOP` for the statements in it
 * that give nothing a name. */
export const nameIn = (file: string, name: string) => `${file}#${name}`;
export const WHOLE = '';
export const TOP = '*';
/** Every method, function and value with a name, but for those in tests. */
export const anyNamed = (name: string) => `.${name}`;

/** The names in a chain (`a.b.c`) or a list (`a, b = …`): longer ones no person
 * wrote. */
const MAX_CHAIN = 20;
/** `a = …`, `a: T = …`, `self.a = …`; in a class also `a: T`. */
const SETS =
  /^\s*((?:(?:self|cls)\.)?\w+(?:\s*,\s*(?:(?:self|cls)\.)?\w+)*)\s*(?::[^=]*)?=(?!=)/;
const DECLARES = /^\s*(\w+)\s*:\s*\S/;
/** The names that a line of `block` gives to something other code can use. */
export function setBy({ text }: Line, block: Block): string[] {
  const names =
    SETS.exec(text)?.[1]
      .split(/\s*,\s*/)
      .slice(0, MAX_CHAIN) ?? [];
  if (block.kind === 'def')
    return names.flatMap((n) => /^(?:self|cls)\.(\w+)$/.exec(n)?.[1] ?? []);
  const declared =
    block.kind === 'class' ? DECLARES.exec(text)?.[1] : undefined;
  return names.length === 0 && declared ? [declared] : names;
}
/** These act on the whole file, whatever name they have. */
const ACTS = /^\s*(?:pytestmark|collect_ignore\w*|__test__)\b|\bimportorskip\b/;
export const IMPORT = /^\s*(?:from|import)\b/;
/** Whether a line of a file does something when the file is loaded. */
const isTop = (block: Block, { text }: Line, names: readonly string[]) =>
  block.kind === 'file' &&
  !IMPORT.test(text) &&
  (names.length === 0 || ACTS.test(text));

/** `a`, `a.b.c` or, behind a bracket, `.b.c`. */
const CHAIN = /(?:(\.\s*)|\b)([A-Za-z_]\w*)((?:\s*\.\s*\w+)*)/g;

export function pythonNames({
  files,
  isTest,
  loadedFor,
}: {
  files: ReadonlyMap<string, NamedFile>;
  /** Whether a file is there for the tests. */
  isTest: (file: string) => boolean;
  /** The files whose names a file can use without naming them in an import. */
  loadedFor: (file: string) => readonly string[];
}): PythonNames {
  const sure = new Map<string, Set<string>>();
  const maybe = new Map<string, Set<string>>();
  const lines = new Map<string, Line[]>();
  const add = (node: string, own: readonly Line[] = []) => {
    if (!lines.has(node)) {
      lines.set(node, []);
      sure.set(node, new Set());
      maybe.set(node, new Set());
    }
    for (const line of own) lines.get(node)!.push(line);
  };
  const link = (from: string, to: string, isSure: boolean) => {
    if (from === to || !lines.has(to)) return;
    maybe.get(from)!.add(to);
    if (isSure) sure.get(from)!.add(to);
  };
  for (const [file, { blocks, bound }] of files) {
    const own: string[] = [];
    for (const name of [WHOLE, TOP, ...bound.map((b) => b.local)])
      add(nameIn(file, name));
    for (const block of blocks) {
      if (block.kind !== 'file') own.push(block.name);
      if (block.kind !== 'file') add(nameIn(file, block.name), block.lines);
      for (const line of block.lines) {
        const names = setBy(line, block);
        for (const name of names) add(nameIn(file, name), [line]);
        own.push(...names);
        if (isTop(block, line, names)) add(nameIn(file, TOP), [line]);
      }
    }
    if (!isTest(file))
      for (const name of own) {
        add(anyNamed(name));
        link(anyNamed(name), nameIn(file, name), false);
      }
  }
  for (const [file, { lexed, blocks, bound }] of files) {
    const modules = new Map(
      bound.map((b) => [
        b.local,
        b.to.flatMap((t) => (t.name === null ? [t.file] : [])),
      ])
    );
    const around = loadedFor(file);
    for (const { local, to } of bound)
      for (const t of to)
        link(nameIn(file, local), nameIn(t.file, t.name ?? WHOLE), !!t.name);
    const found = (word: string) => {
      const here = nameIn(file, word);
      return lines.has(here) ? [here] : around.map((f) => nameIn(f, word));
    };
    /** What a line names: surely, and by the name of a method alone. */
    const usesOf = ({ at, text }: Line) => {
      const direct: string[] = [];
      const byName: string[] = [];
      const code = codeOf(lexed, { at, text });
      for (const m of code.matchAll(CHAIN)) {
        const [all, dot, word, more] = m;
        const rest = (more.match(/\w+/g) ?? []).slice(0, MAX_CHAIN);
        byName.push(...rest.map(anyNamed));
        const after = m.index + all.length;
        // `run(ask=fake)` names a parameter.
        const isParameter =
          /\S/.test(code.slice(0, m.index)) &&
          /^\s?=(?!=)/.test(code.slice(after, after + 3));
        if (dot) byName.push(anyNamed(word));
        else if (word === 'self' || word === 'cls')
          direct.push(...rest.map((name) => nameIn(file, name)));
        else {
          const inModule = (modules.get(word) ?? []).flatMap((f) =>
            rest
              .map((name) => nameIn(f, name))
              .filter((node) => lines.has(node))
              .slice(0, 1)
          );
          const nodes = inModule.length > 0 ? inModule : found(word);
          (isParameter ? byName : direct).push(...nodes);
        }
      }
      // These name a fixture in a string.
      if (/\b(?:usefixtures|getfixturevalue)\b/.test(text))
        for (const s of stringsIn(lexed, { at, text }))
          direct.push(...found(s.text));
      return { direct, byName };
    };
    for (const block of blocks) {
      const { parent } = block;
      const node = nameIn(file, block.name);
      // A class does not run its tests: a runner does.
      if (parent && !(isTest(file) && /^test/.test(block.name)))
        link(nameIn(file, parent.name), node, true);
      for (const line of block.lines) {
        const { direct, byName } = usesOf(line);
        const names = setBy(line, block);
        const from = [node, ...names.map((name) => nameIn(file, name))];
        if (isTop(block, line, names)) from.push(nameIn(file, TOP));
        for (const n of from) {
          for (const to of direct) link(n, to, true);
          for (const to of byName) link(n, to, false);
        }
      }
    }
  }
  const listed = (graph: Map<string, Set<string>>) =>
    new Map([...graph].map(([node, to]) => [node, [...to]]));
  return { sure: listed(sure), maybe: listed(maybe), lines };
}
