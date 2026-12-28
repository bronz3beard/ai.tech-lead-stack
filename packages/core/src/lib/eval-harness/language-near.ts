/**
 * What stands beside an eval or a test and is used by it, in the languages that
 * are not parsed: a stand-in, a scorer, a list of cases. All files of a folder
 * can be one package, but most say nothing about the others. Pure.
 */
import path from 'node:path';

import { assignmentIn } from './language-expressions';
import type { Unit } from './language-links';
import { addTo, codeIn } from './language-statements';

/** The types that a file declares. */
export const TYPES =
  /\b(?:class|struct|object|record|actor|enum|type|defmodule)\s+([\w.]+)|(?<![\w.])([A-Z]\w*)\s*=\s*(?:Struct|Class|Data)\.\w/g;
/** Its block holds what other files can use. */
const HOLDS =
  /\b(?:class|struct|object|interface|trait|enum|extension|(?:def)?module|namespace|actor|mixin|impl|describe|context|shared_\w+)\b/;
/** `let(:client) {`, `val client by lazy {` */
const LAZY = /\b(?:let!?|subject)\(\s*:(\w+)|\b(\w+)\s+by\s+lazy\b/;
/** Set in one function of an object, and used in the others. */
const MEMBER = /(?:@|\bthis\.|\bself\.|\bthis->)(\w+)\s*(?:\|\|)?=(?![=>~])/g;

const levels = new WeakMap<Unit, ReadonlySet<string>>();
/** The names that other files can use: at the level of the file or in a type,
 * but not the variables of a function. */
export function outerNamesOf(unit: Unit): ReadonlySet<string> {
  const known = levels.get(unit);
  if (known) return known;
  const code = codeIn(unit);
  const { statements = [], heads, syntax = '' } = code ?? {};
  const names = new Set(unit.names);
  const { uncommented } = unit.lexed;
  for (const m of uncommented.matchAll(MEMBER)) names.add(m[1]);
  for (let i = 0; i < statements.length;) {
    const { text, last } = statements[i];
    const fn = heads!.get(i);
    const lazy = LAZY.exec(text);
    // A variable of a file is not seen in another one there.
    const isLocal = /^(?:ruby|elixir)$/.test(syntax) && !/^[A-Z]/.test(text);
    const set = fn || isLocal ? [] : (assignmentIn(text)?.names ?? []);
    const types = [...text.matchAll(TYPES)].map((m) => m[1] ?? m[2]);
    for (const name of [fn?.name, lazy?.[1] ?? lazy?.[2], ...set, ...types])
      if (name) names.add(name.split('.').at(-1)!);
    i = !fn && HOLDS.test(text) ? i + 1 : last + 1;
  }
  levels.set(unit, names);
  return names;
}

/** A file, those that it surely uses, and of those beside it the ones that have
 * something it names, or that one of them names. */
export function nearOf({
  unit,
  used,
  beside,
}: {
  unit: Unit;
  used: readonly Unit[];
  beside: readonly Unit[];
}): Unit[] {
  const near = new Set([unit, ...used]);
  for (const u of near)
    for (const name of u.words)
      for (const other of byName(beside).get(name) ?? []) near.add(other);
  return [...near];
}
const indexes = new WeakMap<
  readonly Unit[],
  ReadonlyMap<string, readonly Unit[]>
>();
/** Which of the files has a name for others. */
function byName(units: readonly Unit[]) {
  const known = indexes.get(units);
  if (known) return known;
  const index = new Map<string, Unit[]>();
  for (const u of units) for (const n of outerNamesOf(u)) addTo(index, n, u);
  indexes.set(units, index);
  return index;
}
