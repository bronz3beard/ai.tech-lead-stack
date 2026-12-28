/**
 * What a line of a Python test puts something else in the place of:
 * `patch("app.ask.client")`, `patch.object(Asker, "ask")`,
 * `monkeypatch.setattr(app, "ask", fake)`, `Asker.ask = fake`. Pure.
 */
import type { Lexed } from './lex';
import { type Line, stringsIn } from './python-blocks';
import type { Bound } from './python-imports';
import { anyNamed, nameIn, WHOLE } from './python-names';

/** A replaced name, as a node of the names; `ANYTHING` when it cannot be told. */
export const ANYTHING = '?';
export interface Replaced {
  /** What of this repository. */
  nodes: string[];
  /** What of a package: the name that is set (`openai.OpenAI = other`), or
   * `ANYTHING` when a tool for mocks does it. */
  outside: string[];
}

const CALL = /(?<![\w.])(\w+(?:\s*\.\s*\w+){0,20})\s*\(/g;
/** `partial(patch, …)` */
const PASSED = /(?<![\w.])(\w+)(?=\s{0,9}(?:[,)\]]|$))/g;
/** `Asker.ask = fake`, `app.ask.client.create = fake` */
const ASSIGNS = /^\s*(\w+(?:\.\w+){1,20})\s*(?::[^=]{0,300})?=(?!=)/;
/** `client = Mock()` and `with patch("app.ask.client") as client:` */
const STAND_IN =
  /\b(\w+)\s{0,9}(?::[^=\n]{0,99})?=\s{0,9}(?:\w+\s{0,9}\.\s{0,9}){0,3}\w*Mock\s{0,9}\(|\bpatch(?:\.\w+)?\([^()]{0,999}\)\s{1,9}as\s{1,9}(\w+)/g;
const MAX_ARGUMENTS = 40;
/** Longer or more of them in one line no person wrote. */
const MAX_TEXT = 20_000;
const MAX_CALLS = 200;

/** The arguments of the call whose bracket opens before `from`; null when it
 * does not end. */
function argumentsAt({ at, text }: Line, from: number): Line[] | null {
  const found: Line[] = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < Math.min(text.length, from + MAX_TEXT); i++) {
    const c = text[i];
    const isEnd = depth === 0 && (c === ')' || c === ',');
    if (isEnd) {
      const part = text.slice(start, i);
      if (/\S/.test(part)) found.push({ at: at + start, text: part });
      start = i + 1;
      if (c === ')') return found;
      if (found.length === MAX_ARGUMENTS) return null;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
  }
  return null;
}

export interface MockedFile {
  file: string;
  lexed: Pick<Lexed, 'code' | 'strings'>;
  bound: readonly Bound[];
}

/** Reads one file. `fileOf` is that of the import graph, and `isHere` says
 * whether a module of that name may be in this repository. */
export function mocksIn({
  file: { file, lexed, bound },
  fileOf,
  isHere,
  exists,
  isOutside,
}: {
  file: MockedFile;
  fileOf: (dotted: string) => string | null;
  isHere: (name: string) => boolean;
  /** Whether the names have this node. */
  exists: (node: string) => boolean;
  /** Whether a name in a file holds something of a package: `client = OpenAI()`. */
  isOutside: (file: string, name: string) => boolean;
}): (line: Line) => Replaced {
  // These two replace things in ways of their own.
  if (/^[ \t]*(?:from|import)[ \t]+(?:flexmock|mockito)\b/m.test(lexed.code))
    return () => ({ nodes: [ANYTHING], outside: [] });
  const byLocal = new Map(bound.map((b) => [b.local, b]));
  /** What `patch` and its module are called here. */
  const patches = new Set(['patch']);
  const modules = new Set<string>();
  for (const m of lexed.code.matchAll(/\b(\w+)\s+as\s+(\w+)/g))
    if (m[1] === 'patch') patches.add(m[2]);
    else if (m[1] === 'mock') modules.add(m[2]);
  /** What is set on one of these replaces nothing. */
  const standIns = new Set(
    [...lexed.code.matchAll(STAND_IN)].map((m) => m[1] ?? m[2])
  );
  /** `TARGET = "app.ask"`, set once. */
  const constants = new Map<string, string | null>();
  for (const m of lexed.code.matchAll(/^(\w+)\s*=\s*(["'])[ ]*\2[ \t]*$/gm)) {
    const [text] = stringsIn(lexed, { at: m.index, text: m[0] });
    constants.set(m[1], constants.has(m[1]) ? null : (text?.text ?? null));
  }
  /** The text of an argument; `{` stands where a part is not known. */
  const textOf = (arg: Line): string | null => {
    let out = '';
    let from = 0;
    for (const piece of arg.text.split('+')) {
      const code = piece.trim();
      if (/^\w+$/.test(code)) out += constants.get(code) ?? '{';
      else if (/^(?:[a-zA-Z]{0,2}(["'])\1{0,2}\s*\1{1,3}\s*)+$/.test(code)) {
        const isFilled = /^[a-zA-Z]{0,2}[fF]/.test(code);
        const at = arg.at + from;
        for (const s of stringsIn(lexed, { at, text: piece }))
          out += isFilled
            ? s.text.replace(/\{([^{}]*)\}/g, (_, e: string) =>
                e.trim() === '__name__' ? '' : (constants.get(e.trim()) ?? '{')
              )
            : s.text;
      } else out += '{';
      from += piece.length + 1;
    }
    return out;
  };
  const byName = (name: string | undefined) =>
    name && /^\w+$/.test(name) ? [anyNamed(name)] : [ANYTHING];
  /** The node of `name` in a file, or of any method that is called so. */
  const inFile = (f: string, name: string) =>
    exists(nameIn(f, name)) ? [nameIn(f, name)] : [anyNamed(name)];
  /** `app.ask.Asker.ask` */
  const atPath = (path: string): string[] => {
    // An address (`client.patch("/items")`) is no name of anything.
    if (/[/\s]/.test(path)) return [];
    const parts = path.split('.').slice(0, MAX_ARGUMENTS);
    const last = parts.at(-1);
    if (path.includes('{') && !/^\w+$/.test(parts[0])) return byName(last);
    const known = path.slice(0, /\{|$/.exec(path)!.index);
    const file = fileOf(known.replace(/\.$/, ''));
    if (!file) return isHere(parts[0]) ? byName(last) : [];
    let size = 1;
    while (fileOf(parts.slice(0, size).join('.')) !== file) size++;
    const rest = parts.slice(size);
    // `app.ask.client.create` is no `create` of the app.
    if (rest.length > 1 && isOutside(file, rest[0])) return [];
    if (rest.length > 0)
      return /^\w+$/.test(rest.at(-1)!)
        ? inFile(file, rest.at(-1)!)
        : [ANYTHING];
    // `app.ask` is a module, and may be a function of the package too.
    const above = fileOf(parts.slice(0, -1).join('.'));
    return [
      nameIn(file, WHOLE),
      ...(above && last ? [nameIn(above, last)] : []),
    ];
  };
  /** `object` with the attribute `name`, as in `patch.object(Asker, "ask")`. */
  const atObject = (object: string, name: string | undefined): string[] => {
    const [root, ...more] = object.trim().split(/\s*\.\s*/);
    const from = byLocal.get(root);
    // From another package.
    if (from && from.to.length === 0 && !from.isLost) return [];
    if (!name || !/^\w+$/.test(name)) return [ANYTHING];
    const files = (from?.to ?? []).flatMap((t) =>
      t.name === null ? [t.file] : []
    );
    if (files.length > 0 && files.length === from?.to.length)
      if (more.length === 0) return files.flatMap((f) => inFile(f, name));
    return byName(name);
  };
  /** `patch.dict("sys.modules", {"app.ask": fake})` */
  const modulesIn = (args: readonly Line[]) =>
    args.flatMap((arg) => {
      const strings = stringsIn(lexed, arg);
      return strings.length > 0
        ? strings.flatMap((s) => atPath(s.text))
        : [ANYTHING];
    });
  return (line) => {
    const out: string[][] = [];
    const outside: string[] = [];
    const unknown = { nodes: [ANYTHING], outside };
    let calls = 0;
    for (const m of line.text.matchAll(CALL)) {
      // `mock.patch.object`, `mocker.patch`, `monkeypatch.setattr`
      const parts = m[1].split(/\s*\.\s*/);
      const how =
        /^(?:object|multiple|dict)$/.test(parts.at(-1)!) &&
        patches.has(parts.at(-2) ?? '')
          ? parts.pop()
          : undefined;
      const called = parts.pop()!;
      const receiver = parts.at(-1) ?? 'mock';
      const isPatch =
        patches.has(called) &&
        (/mock/i.test(receiver) || modules.has(receiver));
      const isSet = /^set(?:attr|item)$/.test(called);
      if (!isPatch && !isSet) continue;
      if (++calls > MAX_CALLS) return unknown;
      const args = argumentsAt(line, m.index + m[0].length);
      if (!args) return unknown;
      const [first, second] = args;
      if (!first) continue;
      const isText = /["']/.test(first.text) || /^\s*\w+\s*$/.test(first.text);
      const path = isText ? textOf(first) : null;
      const isPath = path !== null && /["'.]/.test(first.text + path);
      const name = second && textOf(second);
      const isDict = how === 'dict' || called === 'setitem';
      const isModules = /\bsys\.modules\b/.test(first.text + (path ?? ''));
      const size = out.length;
      if (isDict) {
        out.push(
          isModules
            ? modulesIn(args.slice(1, how === 'dict' ? undefined : 2))
            : isPath
              ? atPath(path)
              : atObject(
                  first.text.replace(/\.\s*\w+\s*$/, ''),
                  /(\w+)\s*$/.exec(first.text)?.[1]
                )
        );
      } else if (how === 'multiple')
        for (const arg of args.slice(1)) {
          const key = /^\s*(\w+)\s*=/.exec(arg.text)?.[1];
          out.push(
            !key
              ? [ANYTHING]
              : isPath
                ? atPath(`${path}.${key}`)
                : atObject(first.text, key)
          );
        }
      else if (how === 'object' || (isSet && !isPath))
        out.push(atObject(first.text, name ?? undefined));
      else out.push(path === null ? [ANYTHING] : atPath(path));
      // The values of a dictionary (`os.environ`) are not code, and a plain
      // `setattr(args, "model", name)` is no tool for mocks.
      if ((!isDict || isModules) && out.slice(size).some((o) => !o.length))
        outside.push(isPatch || parts.length > 0 ? ANYTHING : (name ?? ''));
    }
    // `partial(patch, "app.ask.ask")`
    if (!/^\s*(?:from|import)\b/.test(line.text))
      for (const [, word] of line.text.matchAll(PASSED))
        if (patches.has(word) && byLocal.has(word)) out.push([ANYTHING]);
    const [, target] = ASSIGNS.exec(line.text) ?? [];
    const isStandIn = standIns.has(target?.split('.', 1)[0] ?? '');
    if (target && !isStandIn && !/^(?:self|cls)\.\w+$/.test(target)) {
      const at = target.lastIndexOf('.');
      const name = target.slice(at + 1);
      const nodes = atObject(target.slice(0, at), name);
      out.push(nodes);
      if (nodes.length === 0) outside.push(name);
    }
    // `sys.modules["app.ask"] = fake`
    if (/\bsys\.modules\s*\[[^\]]{0,300}\]\s*=(?!=)/.test(line.text)) {
      const nodes = modulesIn([line]);
      out.push(nodes);
      if (nodes.length === 0) outside.push(ANYTHING);
    }
    // `app.dependency_overrides[get_asker] = fake`
    if (/\bdependency_overrides\b/.test(line.text))
      for (const [word] of line.text.matchAll(/\b\w+\b/g))
        if (byLocal.has(word)) out.push([nameIn(file, word)]);
    return { nodes: out.flat(), outside };
  };
}
