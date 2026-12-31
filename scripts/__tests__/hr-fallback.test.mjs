// Most chats have no Ashby or LinkedIn tool. A recruiting skill that names one
// must say what to do without it, so nobody is told a job was posted when it
// was not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.ai/hr-skills'
);
const naming = fs
  .readdirSync(folder)
  .filter((file) => file.endsWith('.md'))
  .map((file) => ({
    name: file.replace(/\.md$/, ''),
    text: fs.readFileSync(path.join(folder, file), 'utf8'),
  }))
  .filter(({ text }) => /ashby|linkedin/i.test(text));

test('there are recruiting skills that use an outside tool', () => {
  assert.ok(naming.length > 0);
});

for (const { name, text } of naming)
  test(`${name} says what to do with no connected tool`, () => {
    const section = text
      .split(/^## /m)
      .find((part) => part.startsWith('Not connected'));
    assert.ok(section, `${name} has no "Not connected" section`);
    const words = section.replace(/\s+/g, ' ');
    assert.match(words, /say so/i);
    assert.match(words, /paste/i);
    assert.match(words, /never (say|claim)/i);
  });
