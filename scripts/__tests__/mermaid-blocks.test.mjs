// Every Mermaid diagram in the repository's Markdown must parse with the
// Mermaid version the web app renders with. A diagram that does not parse
// shows as an error box to the reader, and nothing else catches it.
import { describe, it, before } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', 'out']);
// Hidden folders hold tool state, except these, which hold documents.
const HIDDEN_WITH_DOCS = new Set(['.ai', '.agents', '.github']);

function markdownFiles(dir = root) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isFile()) return /\.mdx?$/.test(entry.name) ? [full] : [];
    if (!entry.isDirectory() || SKIP.has(entry.name)) return [];
    if (entry.name.startsWith('.') && !HIDDEN_WITH_DOCS.has(entry.name))
      return [];
    return markdownFiles(full);
  });
}

// An opening fence: what is before it (indent, also of a list, and `>` of a
// quote), its marks, and `mermaid` in any case, with or without more after it.
const OPEN = /^((?:[ \t]*>)*[ \t]*)(`{3,}|~{3,})[ \t]*mermaid(?:[ \t].*)?$/i;
// Any row that looks like one: the blocks found must be as many.
const LOOSE = /^[ \t>]*(?:`{3,}|~{3,})[ \t]*mermaid\b/gim;

const rowsOf = (text) => text.replace(/\r\n?/g, '\n').split('\n');

export function looseCount(text) {
  return rowsOf(text).join('\n').match(LOOSE)?.length ?? 0;
}

// A block ends at a fence of the same mark, at least as long as the opening
// one, or at the end of the file.
export function mermaidBlocks(text) {
  const rows = rowsOf(text);
  const blocks = [];
  for (let i = 0; i < rows.length; i += 1) {
    const open = OPEN.exec(rows[i]);
    if (!open) continue;
    const [, before, marks] = open;
    // Remove what is before the fence only at the start of a row.
    const strip = (row) => {
      if (row.startsWith(before)) return row.slice(before.length);
      return row.trim() === before.trim() ? '' : row;
    };
    const close = new RegExp(`^${marks[0]}{${marks.length},}[ \\t]*$`);
    const source = [];
    let j = i + 1;
    for (; j < rows.length && !close.test(strip(rows[j])); j += 1)
      source.push(strip(rows[j]));
    blocks.push({ line: i + 1, source: source.join('\n') });
    i = j;
  }
  return blocks;
}

let mermaid;
async function problem(source) {
  try {
    await mermaid.parse(source);
    return '';
  } catch (err) {
    return String(err.message ?? err).split('\n')[0];
  }
}

describe('mermaid blocks', () => {
  before(async () => {
    // Mermaid needs a browser's window and document, also only to parse.
    const { JSDOM } = await import('jsdom');
    const { window } = new JSDOM('<!doctype html><body></body>');
    globalThis.window = window;
    globalThis.document = window.document;
    ({ default: mermaid } = await import('mermaid'));
    mermaid.initialize({ startOnLoad: false });
  });

  it('finds fenced blocks, also indented ones, with their line', () => {
    const text = [
      'a',
      '```mermaid',
      'flowchart TD',
      '  A --> B',
      '```',
      '- item',
      '',
      '  ~~~mermaid',
      '  flowchart LR',
      '    C --> D',
      '  ~~~',
      '```js',
      'x',
      '```',
    ].join('\n');
    assert.deepStrictEqual(mermaidBlocks(text), [
      { line: 2, source: 'flowchart TD\n  A --> B' },
      { line: 8, source: 'flowchart LR\n  C --> D' },
    ]);
  });

  it('finds blocks in quotes, with Windows line ends and longer closing fences', () => {
    const text = [
      '> ```mermaid',
      '> flowchart TD',
      '>',
      '>   A --> B',
      '> ```',
      '````mermaid title="Flow"',
      'flowchart LR',
      '```',
      '````',
      '  ```mermaid',
      '  flowchart LR',
      'C["two  spaces"]',
      '  `````',
    ].join('\r\n');
    assert.deepStrictEqual(mermaidBlocks(text), [
      { line: 1, source: 'flowchart TD\n\n  A --> B' },
      { line: 6, source: 'flowchart LR\n```' },
      { line: 10, source: 'flowchart LR\nC["two  spaces"]' },
    ]);
    assert.strictEqual(looseCount(text), 3);
  });

  it('finds a fence whatever the case of its language name', () => {
    const text = ['```Mermaid', 'flowchart TD', '```', '~~~MERMAID', '~~~'];
    assert.deepStrictEqual(mermaidBlocks(text.join('\n')), [
      { line: 1, source: 'flowchart TD' },
      { line: 4, source: '' },
    ]);
    assert.strictEqual(looseCount(text.join('\n')), 2);
  });

  it('tells a diagram that parses from one that does not', async () => {
    assert.strictEqual(await problem('flowchart TD\n  A --> B'), '');
    assert.notStrictEqual(await problem('flowchart TD\n  A --> --> B'), '');
  });

  it('parses every diagram in the Markdown of this repository', async () => {
    const failures = [];
    let count = 0;
    for (const file of markdownFiles()) {
      const text = fs.readFileSync(file, 'utf8');
      const blocks = mermaidBlocks(text);
      if (blocks.length !== looseCount(text))
        failures.push(
          `${path.relative(root, file)}: a mermaid fence was missed`
        );
      for (const block of blocks) {
        count += 1;
        const message = await problem(block.source);
        if (message)
          failures.push(
            `${path.relative(root, file)}:${block.line}: ${message}`
          );
      }
    }
    assert.ok(count > 0, 'no mermaid block was found: the search is broken');
    assert.deepStrictEqual(failures, []);
  });
});
