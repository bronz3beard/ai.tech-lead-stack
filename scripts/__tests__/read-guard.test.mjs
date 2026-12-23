// The read guard (packages/core/hooks/read-guard.mjs): what it refuses and
// allows, on Claude Code's hook input, run as the editor runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refusedPath } from '../../packages/core/hooks/read-guard.mjs';

const core = fileURLToPath(new URL('../../packages/core', import.meta.url));
const fixture = JSON.parse(
  fs.readFileSync(
    path.join(
      core,
      'src/lib/skills/__tests__/fixtures/skill-source-paths.json'
    ),
    'utf8'
  )
);

test('the path rules match the fixture shared with skill-source-paths.ts', () => {
  const places = { '<install>': '/opt/toolbox', '<project>': '/work/app' };
  const real = (p) =>
    p.replace(/^<\w+>/, (token) => places[token] ?? '/home/someone');
  for (const { path: p, refused } of fixture.cases)
    assert.equal(
      refusedPath(real(p), real('<install>')) !== null,
      refused,
      `${p} refused: ${refused}`
    );
});
