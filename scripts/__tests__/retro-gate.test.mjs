import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const wrapper = path.join(repoRoot, 'scripts/retro-gate.sh');

// A valid proposals file: the first candidate of the script-only digest.
const DIGEST = JSON.parse(
  fs.readFileSync(
    new URL('./fixtures/retro/digests/script-only.json', import.meta.url),
    'utf8'
  )
);
const { schemaVersion, runId, runKind, mode } = DIGEST;
const items = [DIGEST.candidates[0]];
const PROPOSALS = { schemaVersion, runId, runKind, mode, items };

describe('retro-gate.sh', () => {
  test('piped stdio exits 3 and leaves the inbox byte-identical', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-gate-'));
    fs.mkdirSync(path.join(dir, '.dev-team/retro/proposals'), {
      recursive: true,
    });
    const file = '.dev-team/retro/proposals/proposals.json';
    fs.writeFileSync(path.join(dir, file), JSON.stringify(PROPOSALS));
    const inbox = path.join(dir, '.dev-team/inbox.md');
    fs.writeFileSync(inbox, 'existing\n');
    const before = fs.readFileSync(inbox);

    const r = spawnSync('bash', [wrapper, file], {
      cwd: dir,
      encoding: 'utf8',
      input: 'approve\n',
    });

    assert.equal(r.status, 3, r.stderr);
    assert.match(r.stderr, /run this in a terminal you opened yourself/);
    assert.deepEqual(fs.readFileSync(inbox), before);
  });
});
