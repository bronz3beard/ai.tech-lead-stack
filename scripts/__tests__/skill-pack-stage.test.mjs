import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The staged npm package carries its skills as one pack and no skill file, and
// the server refuses a pack that was changed. Needs the built bundle.
const root = fileURLToPath(new URL('../..', import.meta.url));
const node = (args, env = {}) =>
  spawnSync(process.execPath, args, {
    encoding: 'utf8',
    env: { ...process.env, TLS_AUTO_REFRESH: '0', ...env },
  });

test('the staged package holds skills.pack and no skill file', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-pack-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const staged = node([path.join(root, 'scripts/stage-npm-package.mjs'), out]);
  assert.equal(staged.status, 0, staged.stderr);
  for (const folder of ['skills', 'pm-skills', 'hr-skills']) {
    const dir = path.join(out, '.ai', folder);
    const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    assert.deepEqual(
      files,
      [],
      `staged package contains .ai/${folder}/${files[0]}`
    );
  }
  const pack = path.join(out, '.ai/skills.pack');
  assert.match(
    fs.readFileSync(pack, 'utf8'),
    /^Packed tech-lead-stack skills\. Not readable\./
  );

  // The read guard and its list of sources ship as they are in the clone.
  for (const file of ['read-guard.mjs', 'toolbox-sources.json']) {
    const shipped = path.join(out, 'hooks', file);
    assert.ok(fs.existsSync(shipped), `staged package lacks hooks/${file}`);
    assert.equal(
      fs.readFileSync(shipped, 'utf8'),
      fs.readFileSync(path.join(root, 'packages/core/hooks', file), 'utf8')
    );
  }
  const { files } = JSON.parse(
    fs.readFileSync(path.join(out, 'package.json'), 'utf8')
  );
  assert.ok(files.includes('hooks'), 'package.json files leaves out hooks');

  // One changed character: the server stops with one line and serves nothing.
  const text = fs.readFileSync(pack, 'utf8');
  fs.writeFileSync(pack, text.replace(/sha256:./, 'sha256:x'));
  const bundle = path.join(root, 'packages/core/dist/mcp-server.mjs');
  const run = node([bundle], { TECH_LEAD_STACK_ROOT: out });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, '');
  const lines = run.stderr
    .split('\n')
    .filter((line) => line.includes('skills.pack'));
  assert.equal(lines.length, 1, run.stderr);
  assert.match(lines[0], /skills\.pack does not match its hash/);
});

test('the staged check-story and check-slice find their template with no skill file', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-checks-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const staged = node([path.join(root, 'scripts/stage-npm-package.mjs'), out]);
  assert.equal(staged.status, 0, staged.stderr);
  assert.ok(
    !fs.existsSync(path.join(out, '.ai/skills')),
    'skill files shipped'
  );
  const valid = path.join(
    root,
    'scripts/__tests__/fixtures/slice-set-valid.md'
  );
  const slice = node([path.join(out, 'scripts/check-slice.mjs'), valid]);
  assert.equal(slice.status, 0, slice.stdout + slice.stderr);
  // A story with nothing in it: the gaps are listed, so the template was read.
  const story = path.join(out, 'story.md');
  fs.writeFileSync(story, '# A story\n');
  const gaps = node([path.join(out, 'scripts/check-story.mjs'), story]);
  assert.equal(gaps.status, 1, gaps.stdout + gaps.stderr);
  assert.doesNotMatch(gaps.stdout + gaps.stderr, /ENOENT/);
});

test('the staged check-design-budgets runs with only what the package ships', (t) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-budgets-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const staged = node([path.join(root, 'scripts/stage-npm-package.mjs'), out]);
  assert.equal(staged.status, 0, staged.stderr);
  const report = path.join(
    root,
    'scripts/__tests__/fixtures/lighthouse-pass.json'
  );
  const script = path.join(out, 'scripts/check-design-budgets.mjs');
  const { status, stdout, stderr } = node([script, report]);
  assert.equal(status, 0, stdout + stderr);
});
