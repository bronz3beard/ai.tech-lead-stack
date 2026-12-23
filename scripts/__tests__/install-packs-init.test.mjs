import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A scratch HOME must not reach the profile of the shell that runs the tests.
delete process.env.CLAUDE_CONFIG_DIR;

// `init --design/--pm/--hr` end to end, from the bundle `pnpm mcp:build`
// writes, with a scratch HOME and no terminal (so nothing can be asked).
const bundle = fileURLToPath(
  new URL('../../packages/core/dist/mcp-server.mjs', import.meta.url)
);
const blanked = Object.fromEntries(
  ['DATABASE_URL', 'DIRECT_URL', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'].map(
    (k) => [k, '']
  )
);

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-packs-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  // A last argument of { cwd, project: true } runs init inside that project.
  const cli = (...args) => {
    const where = typeof args.at(-1) === 'object' ? args.pop() : {};
    const flags = where.project ? ['--no-rtk'] : ['--no-rtk', '--no-project'];
    return spawnSync(process.execPath, [bundle, 'init', ...flags, ...args], {
      cwd: where.cwd ?? home,
      encoding: 'utf8',
      env: { ...process.env, ...blanked, HOME: home },
    });
  };
  const packs = () =>
    JSON.parse(
      fs.readFileSync(
        path.join(home, '.tech-lead-stack/installed.json'),
        'utf8'
      )
    ).packs;
  return { cli, packs, home };
}

test('a first init installs Developer, plus the packs its flags name', (t) => {
  const { cli, packs } = setup(t);
  const run = cli('--yes', '--pm');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(
    packs(),
    ['developer', 'pm'],
    'init --pm did not record the pm pack'
  );
  assert.match(run.stdout, /Packs: Developer, Product managers/);
  // The summary at the end: what is installed, and the command for the rest.
  assert.match(run.stdout, /\nPacks installed: Developer, Product managers\./);
  assert.match(
    run.stdout,
    /\nAdd a pack: Design and UI with `init --design`, Recruiting with `init --hr`\.\n/
  );
});

test('init --hr on an install adds the pack and asks nothing', (t) => {
  const { cli, packs } = setup(t);
  assert.equal(cli('--yes', '--design').status, 0);
  // No --yes and no terminal: before packs this stopped with "needs answers".
  const run = cli('--hr');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(packs(), ['developer', 'design', 'hr']);
  // A plain init keeps what is installed.
  assert.equal(cli('--yes').status, 0);
  assert.deepEqual(packs(), ['developer', 'design', 'hr']);
});

test('init --pm on an install sets up nothing else without --yes', (t) => {
  const { cli, packs, home } = setup(t);
  fs.mkdirSync(path.join(home, '.claude'));
  assert.equal(cli('--yes').status, 0);
  // Cursor is installed afterwards: a plain init would now connect it.
  fs.mkdirSync(path.join(home, '.cursor'));
  const run = cli('--pm');
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(packs(), ['developer', 'pm']);
  assert.ok(
    !fs.existsSync(path.join(home, '.cursor', 'mcp.json')),
    'init --pm connected an editor without asking'
  );
  assert.match(
    run.stdout,
    /only adds the pack\. Other setup changes .* wait for a normal `init`/
  );
  assert.equal(cli('--yes', '--pm').status, 0);
  assert.ok(fs.existsSync(path.join(home, '.cursor', 'mcp.json')));
});

test('--domains is refused with the flags that replaced it', (t) => {
  const { cli, packs } = setup(t);
  const run = cli('--yes', '--domains', 'eng,pm');
  assert.equal(run.status, 2, '--domains was silently ignored');
  assert.match(run.stderr, /--domains was replaced by --design, --pm and --hr/);
  assert.throws(packs, /ENOENT/);
});

test('project workflow copies follow the packs', (t) => {
  const { cli } = setup(t);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-packs-project-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, '.git'));
  const init = (...args) => {
    const run = cli(...args, { cwd: project, project: true });
    assert.equal(run.status, 0, run.stderr);
  };
  const copied = (rel) => fs.existsSync(path.join(project, '.agents', rel));

  init('--yes');
  assert.ok(copied('workflows/ask.md'));
  assert.ok(
    !copied('workflows/ui-spec-generator.md'),
    'project copy of ui-spec-generator.md with packs [developer]'
  );
  assert.ok(!copied('pm-workflows'), 'project copy of pm-workflows');

  init('--pm', '--design');
  assert.ok(copied('pm-workflows/pm-story-augmenter.md'));
  assert.ok(copied('workflows/ui-spec-generator.md'));
  assert.ok(!copied('hr-workflows'));
});

test('--dry-run records nothing, and a first init still asks', (t) => {
  const { cli, packs } = setup(t);
  assert.equal(cli('--pm', '--dry-run').status, 0);
  assert.throws(packs, /ENOENT/);
  assert.equal(
    cli('--pm').status,
    2,
    'a first init with no terminal must still stop'
  );
});
