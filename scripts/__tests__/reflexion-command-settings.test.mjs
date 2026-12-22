// The reflexion command reads the settings files of the MCP server, in the
// same order (packages/core/src/lib/settings-files.ts).
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'core');
const TMP = await mkdtemp(path.join(os.tmpdir(), 'reflexion-settings-'));
after(() => rm(TMP, { recursive: true, force: true }));

const KEY = 'fake-key-value-0001';
// A planner with no price and a cost limit: the command refuses and names the model.
const settings = (planner) =>
  [`MODEL_PLANNER=${planner}`, `ANTHROPIC_API_KEY=${KEY}`, 'REFLEXION_MAX_COST_USD=3',
    ...['MISTRAL', 'ACME'].flatMap((v) => [`${v}_API_KEY=${KEY}`, `${v}_BASE_URL=http://127.0.0.1:9`])].join('\n');

/** Runs the real command in a child that sees only temp settings files. */
async function command({ env = {}, stackEnvText, homeEnvText }) {
  const dir = await mkdtemp(path.join(TMP, 'case-'));
  const [stack, home] = [path.join(dir, 'stack'), path.join(dir, 'home', '.tech-lead-stack')];
  await Promise.all([mkdir(stack), mkdir(home, { recursive: true })]);
  if (stackEnvText) await writeFile(path.join(stack, '.env'), stackEnvText);
  if (homeEnvText) await writeFile(path.join(home, '.env'), homeEnvText);
  const childEnv = { PATH: process.env.PATH, TECH_LEAD_STACK_ROOT: stack, HOME: path.join(dir, 'home'), ...env };
  const args = ['--import', 'tsx', 'scripts/reflexion-loop.ts', 't', '--repo', dir, '--out', path.join(dir, 'out')];
  return spawnSync(process.execPath, args, { cwd: CORE, env: childEnv, encoding: 'utf8' });
}

const CASES = [
  ['reads the .env of the toolbox folder', { stackEnvText: settings('mistral/x') }, 'mistral/x'],
  ['reads ~/.tech-lead-stack/.env', { homeEnvText: settings('mistral/x') }, 'mistral/x'],
  ['the toolbox .env wins over the home one', { stackEnvText: settings('acme/y'), homeEnvText: settings('mistral/x') }, 'acme/y'],
  ['a real environment variable wins over both', { env: { MODEL_PLANNER: 'acme/y' }, stackEnvText: settings('mistral/x') }, 'acme/y'],
];
for (const [name, input, planner] of CASES) {
  it(name, async () => {
    const run = await command(input);
    assert.strictEqual(run.status, 4, run.stderr);
    assert.match(run.stderr, new RegExp(`no price is known for ${planner}\\.`));
    assert.ok(!run.stderr.includes(KEY) && !run.stdout.includes(KEY), 'a value was printed');
  });
}

it('reads no settings file in the GitHub issue runner', async () => {
  const env = { REFLEXION_COST_LIMIT_FROM: 'runner' };
  const run = await command({ env, stackEnvText: settings('mistral/x'), homeEnvText: settings('mistral/x') });
  assert.notStrictEqual(run.status, 0);
  assert.doesNotMatch(run.stderr, /mistral/);
});
