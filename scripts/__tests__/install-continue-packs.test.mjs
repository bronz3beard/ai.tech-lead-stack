import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { repoRoot, scratch } from './fixtures/scratch-clone.mjs';

// Continue gets the prompts of the installed packs, as Cursor gets their
// skills: Developer always, a pack given now, and one installed earlier.
delete process.env.CLAUDE_CONFIG_DIR;

const promptsIn = (home) => path.join(home, '.continue/prompts');

function install(t, { home = scratch(t, 'home'), flags = [] } = {}) {
  const result = spawnSync(
    'bash',
    [
      path.join(repoRoot, 'install.sh'),
      '--link',
      scratch(t, 'project'),
      '--ide',
      'continue',
      '--ide-only',
      ...flags,
    ],
    { encoding: 'utf8', env: { ...process.env, HOME: home } }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const names = fs.readdirSync(promptsIn(home));
  return {
    home,
    names,
    output: result.stdout + result.stderr,
    packs: {
      developer: names.includes('ask.prompt'),
      design: names.includes('ui-spec-generator.prompt'),
      pm: names.some((n) => n.startsWith('pm-')),
      hr: names.some((n) => n.startsWith('hr-')),
    },
  };
}

test('links the Developer pack alone by default', (t) => {
  const { home, packs } = install(t);
  assert.deepEqual(packs, {
    developer: true,
    design: false,
    pm: false,
    hr: false,
  });
  assert.equal(
    fs.readlinkSync(path.join(promptsIn(home), 'ask.prompt')),
    path.join(repoRoot, '.agents/workflows/ask.md')
  );
  assert.ok(!fs.existsSync(path.join(home, '.tech-lead-stack')));
});

test('links the packs given with the pack flags', (t) => {
  assert.deepEqual(install(t, { flags: ['--design', '--pm'] }).packs, {
    developer: true,
    design: true,
    pm: true,
    hr: false,
  });
  assert.deepEqual(install(t, { flags: ['--domains', 'eng,hr'] }).packs, {
    developer: true,
    design: false,
    pm: false,
    hr: true,
  });
});

test('a pack installed earlier stays, and is recorded', (t) => {
  const { home } = install(t, { flags: ['--design', '--hr'] });
  const { packs } = install(t, { home });
  assert.deepEqual(packs, {
    developer: true,
    design: true,
    pm: false,
    hr: true,
  });
  const record = JSON.parse(
    fs.readFileSync(path.join(home, '.tech-lead-stack/installed.json'), 'utf8')
  );
  assert.deepEqual(record.packs, ['developer', 'design', 'hr']);
});

test('takes out the design links an older install made without asking', (t) => {
  const home = scratch(t, 'home');
  fs.mkdirSync(promptsIn(home), { recursive: true });
  for (const name of fs.readdirSync(path.join(repoRoot, '.agents/workflows')))
    fs.symlinkSync(
      path.join(repoRoot, '.agents/workflows', name),
      path.join(promptsIn(home), name.replace(/\.md$/, '.prompt'))
    );
  const { packs, output } = install(t, { home });
  assert.equal(packs.design, false);
  assert.match(output, /Removed 3 prompt link/);
});

test("replaces a moved clone's links, and leaves the user's own prompts", (t) => {
  const home = scratch(t, 'home');
  const at = (name) => path.join(promptsIn(home), name);
  fs.mkdirSync(promptsIn(home), { recursive: true });
  fs.symlinkSync('/no/such/clone/.agents/workflows/ask.md', at('ask.prompt'));
  fs.writeFileSync(at('plan.prompt'), 'my own plan prompt');
  fs.writeFileSync(path.join(home, 'mine.md'), 'mine');
  fs.symlinkSync(path.join(home, 'mine.md'), at('retro.prompt'));
  fs.symlinkSync(path.join(home, 'mine.md'), at('other.prompt'));
  const { output } = install(t, { home });
  assert.equal(
    fs.readlinkSync(at('ask.prompt')),
    path.join(repoRoot, '.agents/workflows/ask.md')
  );
  assert.equal(
    fs.readFileSync(at('plan.prompt'), 'utf8'),
    'my own plan prompt'
  );
  assert.ok(fs.lstatSync(at('plan.prompt')).isFile());
  assert.equal(fs.readlinkSync(at('retro.prompt')), path.join(home, 'mine.md'));
  assert.equal(fs.readlinkSync(at('other.prompt')), path.join(home, 'mine.md'));
  assert.match(output, /Kept your own .*plan\.prompt/);
});
