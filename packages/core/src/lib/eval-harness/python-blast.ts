/**
 * Blast signals of a Python file, from the lexer's output: 1 file writes, 2 a
 * shell or the network. Level 3 stays the path rule of `blast.ts`. A module
 * must be imported to count. Pure.
 */
import type { BlastSignal } from './blast';
import type { Lexed } from './lex';
import { pythonImports } from './python-imports';

const NETWORK = ['requests', 'httpx', 'aiohttp', 'socket'];
const OS_WRITES =
  'remove|rename|unlink|replace|rmdir|removedirs|mkdir|makedirs|truncate';
const OS_SHELL = 'system|popen|exec[lv]\\w*|spawn[lv]\\w*|posix_spawnp?';
/** Modules whose `open` takes the mode second, as the built-in one. */
const OPENS = new Set('io gzip bz2 lzma codecs aiofiles'.split(' '));
/** `open(`, `io.open(`, `path.open(` or `make().open(`, with what it is
 * called on. */
const OPEN = /(?<![\w.])open\s{0,9}\(|(\w{1,99}|[)\]])\.open\s{0,9}\(/g;
const WRITE_MODE = /^(?=.*[wax+])[rwxabt+]{1,4}$/;

/** Whether an `open(` has a mode with `w`, `a`, `x` or `+`: `mode=`, or the
 * second argument (the first of a path's `open` method). One pass with a stack
 * of open brackets, so nested calls cost no more. */
function opensForWriting({
  lexed: { code, strings },
  methods,
}: {
  lexed: Lexed;
  /** Whether `.open(` is a path's method here. */
  methods: boolean;
}): boolean {
  /** The bracket of each `open(`, and which argument holds its mode. */
  const modeAt = new Map<number, number>();
  for (const m of code.matchAll(OPEN)) {
    const isModule = OPENS.has(m[1] ?? '') || !m[1];
    if (isModule || methods)
      modeAt.set(m.index + m[0].length - 1, isModule ? 1 : 0);
  }
  const stack: { mode?: number; commas: number; from: number }[] = [];
  let next = 0;
  for (let i = 0; i < code.length; i++) {
    const top = stack.at(-1);
    const s = strings[next];
    if (s && i === s.at) {
      if (top?.mode !== undefined && top.from >= 0) {
        const before = code.slice(top.from, i).trim();
        const isMode = /^[rRuUbB]?["']+$/.test(before)
          ? top.commas === top.mode
          : /^mode\s{0,9}=\s{0,9}["']+$/.test(before);
        if (isMode && WRITE_MODE.test(s.text)) return true;
        // Only the first string of an argument can be the whole of it.
        top.from = -1;
      }
      next++;
      if (s.end > i) {
        i = s.end - 1;
        continue;
      }
    }
    if ('([{'.includes(code[i]))
      stack.push({ mode: modeAt.get(i), commas: 0, from: i + 1 });
    else if (')]}'.includes(code[i])) stack.pop();
    else if (code[i] === ',' && top) {
      top.commas++;
      top.from = i + 1;
    }
  }
  return false;
}

export function pythonSignals({
  file,
  lexed,
}: {
  file: string;
  lexed: Lexed;
}): BlastSignal[] {
  const { code } = lexed;
  const out: BlastSignal[] = [];
  const add = (level: number, signal: string) =>
    out.push({ level, signal, file });
  const imports = pythonImports(lexed).filter((i) => i.dots === 0);
  for (const { module, names } of imports) {
    const [top, sub] = module;
    if (top === 'subprocess' || NETWORK.includes(top)) add(2, `import ${top}`);
    // `urllib.parse` only reads addresses.
    const parts = sub ? [sub] : names.length ? names : ['request'];
    if (top === 'urllib' && parts.includes('request')) add(2, 'import urllib');
    if (top === 'shutil') add(1, 'import shutil');
    if (module.join('.') === 'os')
      for (const n of names) {
        if (new RegExp(`^(?:${OS_WRITES})$`).test(n)) add(1, `os.${n}`);
        if (new RegExp(`^(?:${OS_SHELL})$`).test(n)) add(2, `os.${n}`);
      }
  }
  const alias = /(?:\bimport|,)\s{0,9}\bos\s{1,9}as\s{1,9}(\w{1,99})/.exec(
    code
  )?.[1];
  if (imports.some((i) => i.module[0] === 'os' && !i.names.length))
    for (const [forms, level] of [
      [OS_WRITES, 1],
      [OS_SHELL, 2],
    ] as const)
      for (const m of code.matchAll(
        new RegExp(`(?<![\\w.])${alias ?? 'os'}\\.(${forms})\\s{0,9}\\(`, 'g')
      ))
        add(level, `os.${m[1]}`);
  for (const m of code.matchAll(/\.(write_text|write_bytes)\s{0,9}\(/g))
    add(1, m[1]);
  if (/\bcreate_subprocess_(?:exec|shell)\b/.test(code))
    add(2, 'asyncio.create_subprocess');
  const methods = imports.some((i) => i.module[0] === 'pathlib');
  if (methods && /\.unlink\s{0,9}\(/.test(code)) add(1, 'unlink');
  if (opensForWriting({ lexed, methods })) add(1, 'open for writing');
  return out;
}
