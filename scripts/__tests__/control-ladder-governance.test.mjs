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

test('the workflow runs the base branch enforcer on the pull request ladder', () => {
  const workflow = read('.github/workflows/control-ladder.yml');
  for (const expected of [
    /^permissions:\n {2}contents: read$/m,
    /ref: \$\{\{ github\.event\.pull_request\.base\.ref \}\}/,
    /persist-credentials: false/,
    /pnpm install --frozen-lockfile/,
    /git fetch --depth=1 origin "refs\/pull\/\$\{PR_NUMBER\}\/merge"/,
    /PR_AUTHOR: \$\{\{ github\.event\.pull_request\.user\.login \}\}/,
    /validate --file "\$ladder" \\\n\s+--base-ref HEAD --pr-author "\$PR_AUTHOR"/,
    /::notice::The control-ladder enforcer is not on the base branch yet/,
  ]) {
    assert.match(workflow, expected);
  }
});

test('no workflow expression is interpolated into a run script', () => {
  const lines = read('.github/workflows/control-ladder.yml').split('\n');
  let blockIndent = Infinity;
  for (const line of lines) {
    const indent = line.search(/\S/);
    if (indent >= 0 && indent < blockIndent) blockIndent = Infinity;
    if (blockIndent !== Infinity) assert.doesNotMatch(line, /\$\{\{/, line);
    if (/^\s*run: \|$/.test(line)) blockIndent = indent + 1;
  }
});
