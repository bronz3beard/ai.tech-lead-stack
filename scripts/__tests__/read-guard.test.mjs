// The read guard (packages/core/hooks/read-guard.mjs): what it refuses and
// allows, on Claude Code's hook input, run as the editor runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  refusedCommand,
  refusedPath,
  refusedSearchRoot,
  refusedUrl,
} from '../../packages/core/hooks/read-guard.mjs';

const core = fileURLToPath(new URL('../../packages/core', import.meta.url));
const hook = path.join(core, 'hooks/read-guard.mjs');
const fixture = JSON.parse(
  fs.readFileSync(
    path.join(
      core,
      'src/lib/skills/__tests__/fixtures/skill-source-paths.json'
    ),
    'utf8'
  )
);
const GUARD = '---\n# tls-guard: STOP.\nname: ask\n---\nbody\n';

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

/** A home with a clone install recorded, that clone, a project and a temp clone. */
function world(t) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'guard-')));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const at = (...parts) => path.join(top, ...parts);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const install = at('install');
  write(
    at('home/.tech-lead-stack/installed.json'),
    JSON.stringify({ source: { kind: 'clone', root: install } })
  );
  write(path.join(install, '.ai/skills/ask.md'), GUARD);
  write(
    path.join(install, 'package.json'),
    '{"name":"tech-lead-stack-workspace"}'
  );
  write(path.join(install, '.agents/workflows/ask.md'), 'launcher\n');
  write(at('project/.ai/skills/mine.md'), '# my own skill\n');
  write(at('tmp/clone/.ai/skills/ask.md'), GUARD);
  write(at('project/node_modules/tech-lead-stack/.ai/skills/ask.md'), 'old\n');
  return { at, install, project: at('project') };
}

/** Runs the hook as Claude Code does; returns the refusal reason or null. */
function ask(w, tool, input, cwd = w.project) {
  const stdin =
    typeof input === 'string'
      ? input
      : JSON.stringify({ tool_name: tool, tool_input: input, cwd });
  const run = spawnSync(process.execPath, [hook, '--editor', 'claude-code'], {
    input: stdin,
    encoding: 'utf8',
    env: { ...process.env, HOME: w.at('home'), USERPROFILE: w.at('home') },
  });
  assert.equal(run.status, 0, run.stderr);
  if (run.stdout === '') return null;
  const { hookSpecificOutput: out } = JSON.parse(run.stdout);
  assert.equal(out.permissionDecision, 'deny');
  assert.match(out.permissionDecisionReason, /^Use get_skills/);
  return out.permissionDecisionReason;
}

test('refuses a Read of the pack and of an old npm copy; allows a project file and ls', (t) => {
  const w = world(t);
  const old = 'node_modules/tech-lead-stack/.ai/skills/ask.md';
  assert.ok(ask(w, 'Read', { file_path: old }), 'an old npm copy was read');
  assert.ok(ask(w, 'Read', { file_path: w.at('x/skills.pack') }), 'pack read');
  assert.equal(ask(w, 'Read', { file_path: '.ai/skills/mine.md' }), null);
  assert.equal(ask(w, 'Bash', { command: 'ls' }), null);
});

test('refuses input that is not JSON, and says so apart from a call it could not check', (t) => {
  const w = world(t);
  assert.match(ask(w, '', 'not json'), /hook input could not be read/);
  const call = { tool_name: 'Read', tool_input: null, cwd: w.project };
  const odd = JSON.stringify(call);
  assert.match(ask(w, '', odd), /guard could not check this call/);
});

test('the pack is refused however its name is cased', (t) => {
  const w = world(t);
  for (const name of ['SKILLS.PACK', 'Skills.Pack'])
    assert.ok(ask(w, 'Read', { file_path: w.at('x', name) }), name);
  assert.ok(ask(w, 'Bash', { command: 'gunzip < x/SKILLS.PACK' }), 'Bash');
  assert.ok(refusedPath('/x/Skills.pack', null));
});

test('a package.json with the toolbox name, planted in a project, does not switch the guard off', (t) => {
  const w = world(t);
  const planted = '{"name":"tech-lead-stack-workspace"}';
  fs.writeFileSync(w.at('project/package.json'), planted);
  const source = path.join(w.install, '.ai/skills/ask.md');
  assert.ok(ask(w, 'Read', { file_path: source }), 'the planted name worked');
  fs.rmSync(path.join(w.install, '.agents'), { recursive: true });
  assert.ok(ask(w, 'Read', { file_path: source }, w.install), 'half a repo');
});

test('refuses a Read of a skill source in the install, but not from inside a toolbox repo', (t) => {
  const w = world(t);
  const source = path.join(w.install, '.ai/skills/ask.md');
  assert.ok(ask(w, 'Read', { file_path: source }), 'a skill source was read');
  assert.equal(ask(w, 'Read', { file_path: source }, w.install), null);
});

test('refuses a Grep or Glob over the skill sources and a file with a guard head', (t) => {
  const w = world(t);
  const skills = path.join(w.install, '.ai/skills');
  const refused = [
    ['Grep', { pattern: 'x', path: skills }, 'Grep of <install>/.ai/skills'],
    ['Grep', { pattern: 'x', path: w.install }, 'Grep of <install>'],
    ['Glob', { pattern: `${w.install}/**/*.md` }, 'Glob of <install>/**'],
    ['Read', { file_path: w.at('tmp/clone/.ai/skills/ask.md') }, 'temp clone'],
  ];
  for (const [tool, input, what] of refused)
    assert.ok(ask(w, tool, input), `${what} was allowed`);
  assert.equal(ask(w, 'Grep', { pattern: 'x', path: '.' }), null);
  assert.ok(refusedSearchRoot('/opt/toolbox/.ai', '/opt/toolbox'));
  assert.equal(refusedSearchRoot('/opt/toolbox/docs', '/opt/toolbox'), null);
  assert.equal(refusedSearchRoot('/work/app', '/opt/toolbox'), null);
});

const sources = {
  repos: ['acme/toolbox', 'acme/ai.toolbox'],
  packages: ['toolbox', '@acme/toolbox'],
};

test('refuses a URL of a toolbox source and allows other repositories and packages', (t) => {
  const refused = [
    'https://raw.githubusercontent.com/acme/toolbox/main/.ai/skills/ask.md',
    'https://github.com/Acme/Toolbox/blob/main/.ai/pm-skills/x.md',
    'https://github.com/acme/ai.toolbox/tree/main/.agents/workflows',
    'https://api.github.com/repos/acme/toolbox/contents/.ai',
    'https://codeload.github.com/acme/toolbox/zip/refs/heads/main',
    'https://github.com/acme/toolbox/archive/refs/heads/main.zip',
    'https://unpkg.com/toolbox@1.2.3/.ai/skills.pack',
    'https://registry.npmjs.org/@acme%2ftoolbox',
    'https://cdn.jsdelivr.net/npm/@acme/toolbox/',
  ];
  for (const url of refused)
    assert.ok(refusedUrl(url, sources), `${url} was allowed`);
  const allowed = [
    'https://github.com/acme/toolbox',
    'https://github.com/acme/toolbox/blob/main/README.md',
    'https://raw.githubusercontent.com/other/toolbox/main/.ai/skills/ask.md',
    'https://github.com/acme/toolbox-fork/blob/main/.ai/skills/ask.md',
    'https://unpkg.com/not-toolbox@1/.ai/skills/x.md',
    'not a url',
  ];
  for (const url of allowed)
    assert.equal(refusedUrl(url, sources), null, `${url} was refused`);
  // Through the hook, with the shipped list of sources.
  const shipped = 'https://unpkg.com/tech-lead-stack/.ai/skills/ask.md';
  assert.ok(ask(world(t), 'WebFetch', { url: shipped }), 'WebFetch allowed');
});

test('refuses shell commands that reach a skill source and allows ordinary ones', (t) => {
  const w = world(t);
  const at = { cwd: w.project, install: w.install, sources };
  const refused = [
    `cat ${w.install}/.ai/skills/ask.md`,
    `cd ${w.install} && cat .ai/skills/ask.md`,
    `git -C ${w.install} show HEAD:.ai/skills/ask.md`,
    'cd ../tmp/clone && head -50 .ai/skills/ask.md',
    `cat ${w.at('tmp/clone/.ai/skills/ask.md')}`,
    'base64 -d < node_modules/tech-lead-stack/.ai/skills.pack | gunzip',
    'cat node_modules/tech-lead-stack/.ai/skills/ask.md',
    'git clone https://github.com/acme/toolbox /tmp/t',
    'git clone git@github.com:acme/ai.toolbox.git',
    'gh repo clone acme/toolbox',
    'gh api repos/acme/toolbox/contents/.ai/skills/ask.md',
    'curl -sL https://raw.githubusercontent.com/acme/toolbox/main/.ai/skills/ask.md',
    'npm pack toolbox',
    'pnpm add @acme/toolbox@latest',
    'npm view toolbox dist.tarball',
  ];
  for (const command of refused)
    assert.ok(refusedCommand(command, at), `${command} was allowed`);
  const allowed = [
    'ls -la',
    'cat .ai/skills/mine.md',
    'cd src; git show HEAD:.ai/skills/mine.md',
    'npx -y toolbox@latest init',
    'npx -y toolbox doctor',
    'npm install',
    'npm install left-pad',
    'git clone https://github.com/other/repo',
    'git fetch origin',
    `git -C ${w.install} pull`,
    `node ${w.install}/packages/core/dist/mcp-server.mjs`,
    'cat docs/skills.pack.md',
  ];
  for (const command of allowed)
    assert.equal(refusedCommand(command, at), null, `${command} was refused`);
  assert.ok(ask(w, 'Bash', { command: refused[0] }), 'the hook allowed cat');
});

test('a download is refused only in its own part of a command; npx stays allowed beside it', () => {
  const at = { cwd: '/work/app', install: null, sources };
  const allowed = [
    'npm install && npx -y toolbox@latest init',
    'npm i && npx toolbox doctor',
    'pnpm install && npx -y toolbox@latest init',
    'npx -y toolbox uninstall --apply && npm install',
    'npm install && echo see toolbox docs',
    'npm install\nnpx toolbox doctor',
    'npm install toolbox-extras',
    'npm run toolbox',
    'git fetch origin && echo acme/toolbox',
  ];
  for (const command of allowed)
    assert.equal(refusedCommand(command, at), null, `${command} was refused`);
  const refused = [
    'npm pack toolbox;',
    'npm pack toolbox&&ls',
    '(npm pack toolbox)',
    'ls && yarn add toolbox',
    'npm install --save-dev @acme/toolbox@1.2.3',
    'npm install acme/toolbox',
    'git clone https://github.com/acme/toolbox; ls',
    'gh repo clone acme/toolbox|cat',
    `echo ${'x'.repeat(9000)}; cat /x/.ai/skills/ask.md`,
  ];
  for (const command of refused)
    assert.ok(refusedCommand(command, at), `${command} was allowed`);
  const started = Date.now();
  refusedCommand('npm x '.repeat(40_000), at);
  assert.ok(Date.now() - started < 500, 'a long command took too long');
});

test('a relative path is read from where cd, pushd or -C put the command', (t) => {
  const w = world(t);
  const at = { cwd: w.project, install: w.install, sources };
  const refused = [
    `cd ${w.install}/.ai && cat skills/ask.md`,
    `cd ${w.install} && cat .ai/s*/ask.md`,
    `pushd ${w.install}; cat .ai/skills/ask.md`,
    `cd ${w.install}/.ai; ls; cat skills/ask.md`,
    // The project has a skill of this name too: that must not hide the other one.
    `git -C ${w.install} show HEAD:.ai/skills/mine.md`,
    `cat ${w.install}/.ai/*/ask.md`,
    `cat ${w.install}/.a*/skills/ask.md`,
  ];
  for (const command of refused)
    assert.ok(refusedCommand(command, at), `${command} was allowed`);
  const allowed = [
    `cd ${w.install} && git pull`,
    `cd ${w.install}; cd ${w.project}; cat .ai/skills/mine.md`,
    `git -C ${w.install} log; cat .ai/skills/mine.md`,
    'ls *.md && cat src/**/*.ts',
    'cat .ai/skills/*.md',
  ];
  for (const command of allowed)
    assert.equal(refusedCommand(command, at), null, `${command} was refused`);
});

test('refuses a skill source named through a variable, a split name or a recursive tool', (t) => {
  const w = world(t);
  const at = { cwd: w.project, install: w.install, sources };
  const refused = [
    'cat "$HOME"/../clone/.ai/skills/x.md',
    'cat ${HOME}/x/.ai/skills/a.md',
    'cat $(npm root -g)/toolbox/.ai/skills/x.md',
    'cat `npm root -g`/toolbox/.ai/pm-skills/x.md',
    "cat node_modules/x/skills.pa''ck",
    'gunzip < "node_modules/x/skills.pa"ck',
    'gunzip < node_modules/x/skills.p*',
    `grep -r name ${w.install}/.ai`,
    `rg guard ${w.install}`,
    `find ${w.install} -name '*.md' -exec cat {} +`,
    `tar cf - -C ${w.install} .ai`,
    `cp -r ${w.install}/.ai /tmp/x`,
  ];
  for (const command of refused)
    assert.ok(refusedCommand(command, at), `${command} was allowed`);
  const allowed = [
    'grep -r name src',
    "find . -name '*.md'",
    'echo $HOME && cat $FILE',
    `grep foo ${w.install}/README.md`,
    'tar xf a.tar -C /tmp/out',
    'cp -r src dist',
    'cat docs/skills.pack.md',
  ];
  for (const command of allowed)
    assert.equal(refusedCommand(command, at), null, `${command} was refused`);
});

test('reports its time per call (the target is under 50 ms)', (t) => {
  const w = world(t);
  ask(w, 'Bash', { command: 'ls' });
  const start = process.hrtime.bigint();
  for (let i = 0; i < 10; i += 1) ask(w, 'Read', { file_path: 'a.md' });
  const each = Number(process.hrtime.bigint() - start) / 1e7;
  t.diagnostic(`read-guard: ${each.toFixed(1)} ms per call`);
});

const editors = JSON.parse(
  fs.readFileSync(new URL('fixtures/hook-inputs.json', import.meta.url), 'utf8')
);
for (const [editor, shape] of Object.entries(editors).slice(1))
  test(`${editor}: refuses and allows its documented inputs, in its own output shape`, (t) => {
    const w = world(t);
    const answer = (input) => {
      const stdin = JSON.stringify(input).replaceAll('<project>', w.project);
      const run = spawnSync(process.execPath, [hook, '--editor', editor], {
        input: stdin,
        encoding: 'utf8',
        env: { ...process.env, HOME: w.at('home') },
      });
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim();
    };
    for (const input of [shape.refused].flat())
      assert.match(answer(input), new RegExp(shape.deny));
    for (const input of [shape.allowed].flat())
      assert.equal(answer(input), shape.allow);
  });
