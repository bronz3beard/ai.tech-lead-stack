/**
 * Whether an eval hands the code of the product an object of its own, in the
 * languages that are not parsed. Of its own cases it hands over what is in
 * them, so an object of a type that is declared beside the eval stands in for
 * something: for the model, as far as can be told. Its name need not say so.
 * Read with text patterns. Pure.
 */
import { PATH, type Unit } from './language-links';
import { closing } from './language-statements';

/** What is in brackets is not longer. */
const MAX_TEXT = 4_000;
/** More of them no person wrote. */
const MAX_USES = 3_000;
const TYPES =
  /\b(?:class|struct|object|record|actor|enum|type|defmodule)\s+([\w.]+)|(?<![\w.])([A-Z]\w*)\s*=\s*(?:Struct|Class|Data)\.\w/g;
/** An object of a class without a name; Java: `new Client() { … }`. */
const NAMELESS =
  /\bnew\s+class\b|\bobject\s*:|\bnew\s+[\w.<>]+\s*\((?:[^()]|\([^()]*\))*\)\s*\{\s*(?:@|public\b)/;
/** What makes an object of the type before it. */
const MAKES = /^(?:new|default|INSTANCE|shared)$/;
/** Where the bracket at `from` closes, as far as one can be. */
const closed = (body: string, from: number) =>
  from + closing(body.slice(from, from + MAX_TEXT), 0);
/** What stands behind a name of the product: the arguments of each call in
 * `Asker(client).ask(q)` and `planner.Planner{Client: c}`. */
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
      // `Replier.new client: canned`
      if (/\.(?:rb|exs?)$/.test(file) && /^[ \t]+[\w:&%@]/.test(rest))
        out.push(/^(?:.*,\s*\n)*.*/.exec(body.slice(i, i + MAX_TEXT))![0]);
      return out;
    }
  }
}
export function handsOwnObject({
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
}): boolean {
  const types = new Set(
    units.flatMap(({ body }) =>
      [...body.matchAll(TYPES)].map((m) => (m[1] ?? m[2]).split('.').at(-1)!)
    )
  );
  const given = new Set<string>();
  /** Whether a value is or holds such an object as a whole: `q.text` is a part
   * of one. */
  const holdsOwn = (value: string): boolean => {
    if (NAMELESS.test(value)) return true;
    const text = value.replace(/\$this\.|\b(?:this|self)\.|[$@]/g, '');
    const word = /(?<![\w.])[\p{L}_]\w*(?:\s*[?!]?\.\s*\w+)*/gu;
    for (let m = word.exec(text); m; m = word.exec(text)) {
      const names = m[0].split(/\s*[?!]?\.\s*/);
      const from = text.slice(word.lastIndex).search(/\S|$/) + word.lastIndex;
      const isLabel = /^(?::(?!:)|=(?![=>~]))/.test(text.slice(from, from + 2));
      // `[]Case{…}`: a list of cases.
      if (isLabel || /[\]<]\s*$/.test(text.slice(0, m.index))) continue;
      if (MAKES.test(names.at(-1)!)) names.pop();
      if (types.has(names.at(-1) ?? '')) {
        const end = /[({]/.test(text[from]) ? closing(text, from) + 1 : from;
        if (!/^\s*[?!]?\./.test(text.slice(end))) return true;
      }
    }
    return false;
  };

  const [unit] = units;
  const { file, body } = unit;
  let uses = 0;
  for (const { 0: name, index } of body.matchAll(PATH)) {
    const to = through.get(file)?.get(name);
    if (!to || isBeside(to)) continue;
    if (uses++ > MAX_USES) return true;
    for (const value of givenTo(unit, index + name.length)) given.add(value);
  }
  return [...given].some(holdsOwn);
}
