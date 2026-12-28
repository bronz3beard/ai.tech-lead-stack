/**
 * The functions and classes of a Python file, each with its own lines, from the
 * lexer's output (no parser). Pure.
 */
import type { Lexed } from './lex';

/** A statement, or the first line of a block, with what goes on inside its
 * brackets and strings. */
export interface Line {
  at: number;
  /** Its code: the contents of strings are blank. */
  text: string;
}
export interface Block {
  kind: 'file' | 'class' | 'def';
  name: string;
  parent: Block | null;
  /** Its decorators, its first line, and what is in no other block. */
  lines: Line[];
  /** Whether it is there in any case, not only under an `if` or a `try`. */
  isPlain: boolean;
}

/** The lines of a file; one that goes on in a bracket or a string is one. */
function linesOf({ code, strings }: Pick<Lexed, 'code' | 'strings'>): Line[] {
  const lines: Line[] = [];
  let [from, depth, next] = [0, 0, 0];
  for (let i = 0; i <= code.length; i++) {
    while (next < strings.length && strings[next].at < i) next++;
    // An empty string ends where it starts.
    if (strings[next]?.at === i) i = Math.max(i, strings[next++].end);
    const c = code[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}')
      depth = Math.max(0, depth - 1);
    else if (c === '\\' && /^\r?\n/.test(code.slice(i + 1, i + 3))) i++;
    else if (i >= code.length || (c === '\n' && depth === 0)) {
      const text = code.slice(from, i);
      if (/\S/.test(text)) lines.push({ at: from, text });
      from = i + 1;
    }
  }
  return lines;
}

/** The strings in a line, or in another piece of the code. */
export function stringsIn(
  { strings }: Pick<Lexed, 'strings'>,
  { at, text }: Line
): Lexed['strings'] {
  let [low, high] = [0, strings.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (strings[mid].at < at) low = mid + 1;
    else high = mid;
  }
  const found: Lexed['strings'] = [];
  for (let i = low; i < strings.length; i++) {
    if (strings[i].at >= at + text.length) break;
    found.push(strings[i]);
  }
  return found;
}

const HEAD = /^\s*(?:async\s+)?(def|class)\s+(\w+)/;

/** The blocks of a file in source order; the first one is the file itself. */
export function blocksOf(lexed: Pick<Lexed, 'code' | 'strings'>): Block[] {
  const file: Block = {
    kind: 'file',
    name: '',
    parent: null,
    lines: [],
    isPlain: true,
  };
  const blocks = [file];
  /** The blocks around a line. `inside` is how far their own lines stand in. */
  const open = [{ block: file, indent: -1, inside: 0 }];
  let decorators: Line[] = [];
  for (const line of linesOf(lexed)) {
    const indent = line.text.search(/\S/);
    while (open.length > 1 && open.at(-1)!.indent >= indent) open.pop();
    const top = open.at(-1)!;
    if (top.inside < 0) top.inside = indent;
    if (line.text[indent] === '@') {
      decorators.push(line);
      continue;
    }
    const head = HEAD.exec(line.text);
    if (!head) {
      for (const own of [...decorators, line]) top.block.lines.push(own);
      decorators = [];
      continue;
    }
    const block: Block = {
      kind: head[1] === 'def' ? 'def' : 'class',
      name: head[2],
      parent: top.block,
      lines: [...decorators, line],
      isPlain: top.inside === indent,
    };
    decorators = [];
    blocks.push(block);
    open.push({ block, indent, inside: -1 });
  }
  return blocks;
}
