// LOCAL_MODEL_CLASS is resolved in three places that do not import each other:
// scripts/retro/model-class.mjs, eval-harness/model-class.ts, and the MCP
// server (mcp-server/config.ts loads the .env files, class-overrides.ts checks
// the value). One table runs through all three, so a drift in any one fails.
import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { resolveModelClass as retro } from '../retro/model-class.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORE = path.join(ROOT, 'packages', 'core', 'src');
const coreUrl = (file) => JSON.stringify(pathToFileURL(path.join(CORE, file)).href);
const { resolveModelClass: evalHarness } = await tsImport(
  '../../packages/core/src/lib/eval-harness/model-class.ts', import.meta.url);

// Loads the real config.ts (import-time dotenv), then reads the value as the
// pipeline handler does.
const CHILD = `await import(${coreUrl('mcp-server/config.ts')});
const { parseLocalModelClass } = await import(${coreUrl('lib/skills/class-overrides.ts')});
try { console.log(JSON.stringify({ modelClass: parseLocalModelClass(process.env.LOCAL_MODEL_CLASS) ?? null })); }
catch (error) { console.log(JSON.stringify({ error: error.message })); }`;

const TMP = await mkdtemp(path.join(os.tmpdir(), 'model-class-parity-'));
after(() => rm(TMP, { recursive: true, force: true }));

/** Runs the MCP server path in a child that sees only temp .env files and an allow-listed env. */
async function mcpServer({ env, stackEnvText, homeEnvText }) {
  const dir = await mkdtemp(path.join(TMP, 'case-'));
  const stack = path.join(dir, 'stack');
  const settings = path.join(dir, 'home', '.tech-lead-stack');
  await mkdir(stack);
  await mkdir(settings, { recursive: true });
  if (stackEnvText !== undefined) await writeFile(path.join(stack, '.env'), stackEnvText);
  if (homeEnvText !== undefined) await writeFile(path.join(settings, '.env'), homeEnvText);
  const childEnv = { PATH: process.env.PATH, TECH_LEAD_STACK_ROOT: stack, HOME: path.join(dir, 'home') };
  if (env !== undefined) childEnv.LOCAL_MODEL_CLASS = env;
  const r = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', CHILD],
    { cwd: ROOT, env: childEnv, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const set = (value) => `LOCAL_MODEL_CLASS=${value}`;
const rejects = (value) => new RegExp(`LOCAL_MODEL_CLASS: "${value}" is not a class\\. Use small, mid, large`);
const CASES = [
  ['the flag wins over everything', { flag: 'small', env: 'large', stackEnvText: set('mid'), homeEnvText: set('mid') }, { modelClass: 'small', source: 'flag' }],
  ['a bad flag is rejected', { flag: 'tiny' }, { throws: 'tiny' }],
  ['a blank flag stops the search', { flag: '', env: 'large' }, { modelClass: null, source: 'flag' }],
  ['the shell env wins over the .env files', { env: 'MID', stackEnvText: set('large') }, { modelClass: 'mid', source: 'env' }],
  ['the stack .env wins over the home .env', { stackEnvText: set('"large"'), homeEnvText: set('small') }, { modelClass: 'large', source: 'stack-env' }],
  ['the home .env is the last source', { stackEnvText: 'OTHER=1', homeEnvText: set('small') }, { modelClass: 'small', source: 'home-env' }],
  ['nothing set means no class', {}, { modelClass: null, source: 'none' }],
  ['a blank shell env stops the search', { env: '', stackEnvText: set('small') }, { modelClass: null, source: 'env' }],
  ['a whitespace shell env stops the search', { env: ' ', stackEnvText: set('small') }, { modelClass: null, source: 'env' }],
  ['a blank stack .env stops the search', { stackEnvText: set(''), homeEnvText: set('small') }, { modelClass: null, source: 'stack-env' }],
  ['a bad shell env is rejected', { env: 'tiny' }, { throws: 'tiny' }],
  ['a bad stack .env is rejected', { stackEnvText: set('medium'), homeEnvText: set('small') }, { throws: 'medium' }],
];

for (const [name, input, want] of CASES) {
  describe(name, () => {
    for (const [label, resolve] of [['retro', retro], ['eval-harness', evalHarness]]) {
      it(label, () => {
        if (want.throws) return assert.throws(() => resolve(input), rejects(want.throws));
        const { modelClass, source } = resolve(input);
        assert.deepStrictEqual({ modelClass, source }, want);
      });
    }
    // The server has no flag; it exposes only the value, not where it came from.
    if ('flag' in input) return;
    it('mcp-server', async () => {
      const got = await mcpServer(input);
      if (want.throws) return assert.match(got.error ?? JSON.stringify(got), rejects(want.throws));
      assert.deepStrictEqual(got, { modelClass: want.modelClass });
    });
  });
}
