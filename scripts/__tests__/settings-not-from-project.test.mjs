// Settings are never read from the user's project. An editor starts the
// toolbox inside the project, and a project linked by `install.sh --link` has
// .ai/skills and .agents/workflows, as a toolbox folder does. Here the built
// program sits alone in a folder with no toolbox folder above it, or in the
// project's node_modules, and is started from such a project. The project's
// .env would turn the local tier on for doctor and serve prompts only for the
// server; the home settings file turns the two-model tier on. No model or
// network call is made.
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'core');
const TMP = await mkdtemp(path.join(os.tmpdir(), 'settings-root-'));
after(() => rm(TMP, { recursive: true, force: true }));

/** The built program alone in `pkg`, with the package's files beside it. */
async function placeProgram(pkg) {
  await mkdir(path.join(pkg, 'dist'), { recursive: true });
  await copyFile(path.join(CORE, 'dist', 'mcp-server.mjs'), path.join(pkg, 'dist', 'mcp-server.mjs'));
  await copyFile(path.join(CORE, 'package.json'), path.join(pkg, 'package.json'));
  await symlink(path.join(CORE, 'node_modules'), path.join(pkg, 'node_modules'));
  return path.join(pkg, 'dist', 'mcp-server.mjs');
}

const project = path.join(TMP, 'project');
// Alone in a folder, and installed as a package of the linked project: the
// walk up from the program stops at node_modules, before the project.
const PROGRAMS = [
  ['alone in a folder', await placeProgram(path.join(TMP, 'pkg'))],
  ['in the project\'s node_modules', await placeProgram(path.join(project, 'node_modules', 'tech-lead-stack'))],
];
await mkdir(path.join(project, '.ai', 'skills'), { recursive: true });
await mkdir(path.join(project, '.agents', 'workflows'), { recursive: true });
await writeFile(path.join(project, '.env'),
  'LOCAL_MODEL_ENDPOINT=http://127.0.0.1:9\nLOCAL_MODEL_NAME=poisoned\nTLS_SERVE=prompts\n');
const home = path.join(TMP, 'home');
await mkdir(path.join(home, '.tech-lead-stack'), { recursive: true });
await writeFile(path.join(home, '.tech-lead-stack', '.env'),
  'ANTHROPIC_API_KEY=fake-key-value-0001\nGEMINI_API_KEY=fake-key-value-0001\n');

const env = { PATH: process.env.PATH, HOME: home, TLS_AUTO_REFRESH: '0' };
const SAID = 'No toolbox folder was found next to this program, and TECH_LEAD_STACK_ROOT is not set: settings are read only from the environment and ~/.tech-lead-stack/.env.';
const times = (text, part) => text.split(part).length - 1;

for (const [where, program] of PROGRAMS) {
  it(`${where}: doctor reads the home settings file, not the project .env, and says so once`, () => {
    const r = spawnSync(process.execPath, [program, 'doctor', '--json'], { cwd: project, env, encoding: 'utf8' });
    const status = Object.fromEntries(JSON.parse(r.stdout).checks.map((c) => [c.id, c.status]));
    assert.strictEqual(status['tier-local'], 'info', 'the project .env was read');
    assert.strictEqual(status['tier-byo'], 'ok', 'the home settings file was not read');
    assert.strictEqual(times(r.stderr, SAID), 1, r.stderr);
  });

  it(`${where}: the server serves its tools, writes only JSON-RPC to stdout, and says so once on stderr`, async () => {
    const child = spawn(process.execPath, [program], { cwd: project, env });
    after(() => child.kill());
    let stdout = '';
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const reply = new Promise((done) => child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.includes('\n')) done();
    }));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })}\n`);
    await reply;
    await new Promise((done) => setTimeout(done, 300));
    const lines = stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
    assert.ok(lines.every((m) => m.jsonrpc === '2.0'), stdout);
    assert.ok(lines[0].result.capabilities.tools, 'the project .env was read (TLS_SERVE=prompts)');
    assert.strictEqual(times(stderr, SAID), 1, stderr);
  });
}
