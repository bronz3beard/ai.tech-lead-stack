import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (file) =>
  fs.readFileSync(
    fileURLToPath(new URL(`../../${file}`, import.meta.url)),
    'utf8'
  );

test('CODEOWNERS gives the ladder, its enforcer and its wiring to the owner', () => {
  const lines = read('.github/CODEOWNERS').split('\n');
  const star = lines.indexOf('* @bronz3beard');
  assert.ok(star >= 0, 'the default * line is there');
  for (const owned of [
    '/.ai/control-ladder.json',
    '/packages/core/src/lib/control-ladder/',
    '/packages/core/scripts/control-ladder.ts',
    '/scripts/control-ladder.sh',
    '/.github/workflows/control-ladder.yml',
  ]) {
    // After the * line, because the last matching line wins.
    assert.ok(lines.indexOf(`${owned} @bronz3beard`) > star, owned);
  }
});
