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
    if (entry.isFile()) return entry.name.endsWith('.md') ? [full] : [];
    if (!entry.isDirectory() || SKIP.has(entry.name)) return [];
    if (entry.name.startsWith('.') && !HIDDEN_WITH_DOCS.has(entry.name))
      return [];
    return markdownFiles(full);
  });
}

// A fenced block, also one indented inside a list. The closing fence has the
// same indent and the same marks as the opening one.
const FENCE = /^([ \t]*)(`{3,}|~{3,})mermaid[ \t]*\n([\s\S]*?)\n\1\2[ \t]*$/gm;

export function mermaidBlocks(text) {
  return [...text.matchAll(FENCE)].map((match) => ({
    line: text.slice(0, match.index).split('\n').length,
    source: match[3]
      .split('\n')
      .map((row) => row.replace(match[1], ''))
      .join('\n'),
  }));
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

  it('tells a diagram that parses from one that does not', async () => {
    assert.strictEqual(await problem('flowchart TD\n  A --> B'), '');
    assert.notStrictEqual(await problem('flowchart TD\n  A --> --> B'), '');
  });

  it('parses every diagram in the Markdown of this repository', async () => {
    const failures = [];
    let count = 0;
    for (const file of markdownFiles()) {
      for (const block of mermaidBlocks(fs.readFileSync(file, 'utf8'))) {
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
