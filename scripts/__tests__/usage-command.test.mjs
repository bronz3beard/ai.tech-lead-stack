// `tech-lead-stack usage` sums up the local usage log: totals, the most-used
// skills and the ones never used, over all time or the last --days.
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'packages',
  'core'
);
const TMP = await mkdtemp(path.join(os.tmpdir(), 'usage-command-'));
after(() => rm(TMP, { recursive: true, force: true }));
// A toolbox with three skills, so the clone's own .env and log are never read.
const ROOT = path.join(TMP, 'root');
await mkdir(path.join(ROOT, '.ai', 'skills'), { recursive: true });
await mkdir(path.join(ROOT, '.agents', 'workflows'), { recursive: true });
const entries = ['plan', 'review', 'retro'].map((s) => ({
  name: s,
  fetchName: s,
}));
await writeFile(
  path.join(ROOT, '.ai', 'agent-surfaces.json'),
  JSON.stringify({ entries })
);
const LOG = path.join(TMP, 'usage.jsonl');
const ago = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const line = (skill, days, outcome = 'loaded') =>
  JSON.stringify({
    skill,
    time: ago(days),
    method: 'tools/call',
    outcome,
    durationMs: 3,
  });
await writeFile(
  LOG,
  [
    line('plan', 1),
    line('plan', 2),
    line('review', 40),
    line('nope', 1, 'not-found'),
    'not json',
  ].join('\n') + '\n'
);

const usage = (args, env = {}) =>
  spawnSync(
    process.execPath,
    ['--import', 'tsx', 'src/cli/main.ts', 'usage', ...args],
    {
      cwd: CORE,
      env: {
        PATH: process.env.PATH,
        HOME: TMP,
        TECH_LEAD_STACK_ROOT: ROOT,
        TLS_USAGE_LOG_FILE: LOG,
        ...env,
      },
      encoding: 'utf8',
    }
  );

it('sums up the whole log: totals, most used, never used', () => {
  const r = usage([]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /All time: 4 skill uses \(3 loaded, 1 not found\), 1 line skipped/
  );
  assert.match(
    r.stdout,
    /Most used:\n {2}2 {2}plan\n {2}1 {2}review\n {2}1 {2}nope/
  );
  assert.match(r.stdout, /Never used: retro/);
});

it('--days counts only the last days', () => {
  const r = usage(['--days', '30']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /Last 30 days: 3 skill uses \(2 loaded, 1 not found\)/
  );
  assert.match(r.stdout, /Never used: retro, review/);
  assert.strictEqual(usage(['--days', 'x']).status, 2);
});

it('takes --days=<n> too, and stops on any other argument', () => {
  assert.match(usage(['--days=30']).stdout, /Last 30 days: 3 skill uses/);
  for (const args of [['--bogus'], ['--days', '0x10'], ['--days=1.5']]) {
    const r = usage(args);
    assert.strictEqual(r.status, 2, `${args}: ${r.stdout}`);
    assert.match(r.stderr, /Usage: tech-lead-stack usage \[--days <n>\]/);
  }
});

it('says how to turn the log on when there is none', () => {
  const r = usage([], { TLS_USAGE_LOG_FILE: path.join(TMP, 'none.jsonl') });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /No usage log at .*none\.jsonl\. Turn it on with: tech-lead-stack init --usage-log/
  );
});

it('counts the part of the log moved aside at 5 MB (usage.1.jsonl) too', async () => {
  const file = path.join(TMP, 'moved', 'usage.jsonl');
  await mkdir(path.dirname(file));
  await writeFile(
    path.join(TMP, 'moved', 'usage.1.jsonl'),
    `${line('retro', 1)}\n`
  );
  await writeFile(file, `${line('plan', 1)}\n`);
  const r = usage([], { TLS_USAGE_LOG_FILE: file });
  assert.match(r.stdout, /All time: 2 skill uses/);
  assert.match(r.stdout, /Never used: review/);
});
