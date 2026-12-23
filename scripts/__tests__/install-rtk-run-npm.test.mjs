import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { removeOwned } from '../../packages/core/src/install/copies.mjs';
import {
  NPM_TOOLS,
  SWITCH_DOC,
  rtkRunPath,
  writeRtkRunStub,
} from '../../packages/core/src/install/rtk-run.mjs';

// The npm package ships a few scripts. npm init's ./.ai/rtk-run forwards
// `run <tool>` for those to `tech-lead-stack tool`, and for every other tool
// it must fail clearly instead of being missing or silently doing nothing.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('the npm .ai/rtk-run is executable, fails clearly for a tool that is not shipped, and uninstall removes it', (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-npm-project-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, '.git'));
  const manifest = { version: null, files: {} };
  const write = (spec) =>
    writeRtkRunStub({ projectDir: project, manifest, spec });
  for (const spec of [undefined, 'tech-lead-stack@9.9.9'])
    assert.throws(
      () => write(spec),
      /the stand-in needs the package the MCP server runs/
    );
  // A newer major rewrites the stand-in, so it calls what the server runs.
  assert.equal(write('tech-lead-stack@8'), 'written');
  assert.equal(write('tech-lead-stack@9'), 'written');
  assert.equal(write('tech-lead-stack@9'), 'same');
  assert.equal(fs.statSync(rtkRunPath(project)).mode & 0o777, 0o755);

  const result = spawnSync('./.ai/rtk-run', ['list'], {
    cwd: project,
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.equal(
    result.stderr,
    `rtk-run: this tool needs a cloned stack (it is not in the npm package); see ${SWITCH_DOC} in the toolbox repository\n`
  );
  const other = spawnSync('./.ai/rtk-run', ['run', 'visual-verifier'], {
    cwd: project,
    encoding: 'utf8',
  });
  assert.equal(other.status, 2);

  // A stand-in for npx that prints its arguments: nothing is downloaded.
  const bin = path.join(project, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'npx'),
    '#!/bin/sh\necho "npx $*"\nexit 7\n',
    { mode: 0o755 }
  );
  const env = { PATH: `${bin}:/bin:/usr/bin` };
  for (const tool of Object.keys(NPM_TOOLS)) {
    const run = spawnSync('./.ai/rtk-run', ['run', tool, '--flag', 'a b'], {
      cwd: project,
      encoding: 'utf8',
      env,
    });
    assert.equal(
      run.stdout,
      `npx -y tech-lead-stack@9 tool ${tool} --flag a b\n`
    );
    assert.equal(run.status, 7, 'the exit code of the tool is passed on');
  }
  fs.rmSync(bin, { recursive: true });

  removeOwned({ manifest, apply: true });
  assert.deepEqual(
    fs.readdirSync(project),
    ['.git'],
    'uninstall left .ai behind'
  );
});

test('the link in its message names a heading of the switch guide', () => {
  const [file, anchor] = SWITCH_DOC.split('#');
  const slugs = fs
    .readFileSync(path.join(repoRoot, file), 'utf8')
    .match(/^#+ .+$/gm)
    .map((h) =>
      h
        .replace(/^#+ /, '')
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s/g, '-')
    );
  assert.ok(slugs.includes(anchor), `${file} has no heading for #${anchor}`);
});
