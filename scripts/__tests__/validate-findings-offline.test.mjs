// P0a.3: validate-findings cannot reach a model, the network or a child
// process (LR2): its import graph, a run Node denies the network, a tripwire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const core = fileURLToPath(new URL('../../packages/core', import.meta.url));
const entry = path.join(core, 'scripts/validate-findings.ts');
const tmp = fs.realpathSync(os.tmpdir());
const dir = fs.mkdtempSync(path.join(tmp, 'findings-offline-'));
const fixture = path.join(dir, 'findings.json');
const generatedAt = '2026-12-13T10:00:00Z';
const body = { schemaVersion: 1, source: 'x', generatedAt, findings: [] };
fs.writeFileSync(fixture, JSON.stringify(body));
// No model variables; TMPDIR pinned so tsx's cache lands where writes are allowed.
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmp };
const run = (args, script = [entry, fixture]) =>
  spawnSync(process.execPath, [...args, ...script], {
    cwd: core,
    env,
    encoding: 'utf8',
  });

test('the import graph is node:fs, node:path and zod only', () => {
  const bare = new Set();
  const walked = new Set();
  const walk = (file) => {
    if (walked.has(file)) return;
    walked.add(file);
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /fetch\(|WebSocket|XMLHttpRequest|binding/, file);
    const { importedFiles } = ts.preProcessFile(src, true, true);
    for (const { fileName } of importedFiles) {
      if (!fileName.startsWith('.')) bare.add(fileName);
      else walk(`${path.resolve(path.dirname(file), fileName)}.ts`);
    }
  };
  walk(entry);
  assert.ok(walked.size >= 2, 'the walk reaches the schema module');
  assert.deepEqual([...bare].sort(), ['node:fs', 'node:path', 'zod']);
  const zod = path.join(core, 'node_modules/zod/package.json');
  const { dependencies = {} } = JSON.parse(fs.readFileSync(zod, 'utf8'));
  assert.deepEqual(dependencies, {}, 'zod pulls in nothing');
});

const permission = process.allowedNodeEnvironmentFlags.has('--allow-net');
test('it runs with the network and child processes denied by Node', (t) => {
  if (!permission) return t.skip('needs --allow-net (Node >= 25)');
  const allow = ['--allow-fs-read=*', `--allow-fs-write=${tmp}/*`];
  const r = run([
    '--permission',
    ...allow,
    '--allow-worker',
    '--import',
    'tsx',
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /findings\.json valid: 0 findings/);
});
