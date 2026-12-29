/** @jest-environment node */
/**
 * End-to-end checks of `tech-lead-stack continuity` in real, throwaway git
 * repositories: a project with a "local" and a "cloud" clone, and a private
 * handover repository (the store) with a clone for each side. Fixture steps a
 * human would take (commit, push, pull) use git directly; the CLI under test
 * only ever reads git and writes the record file.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type GitExec,
  assertEvidenceCommand,
  assertReadOnlyGit,
  defaultGitExec,
} from './continuity-git';
import { runContinuity } from './continuity';

const HUMAN = ['--actor', 'human', '--name', 'tech-lead'];
const LOCAL_AGENT = [
  '--actor',
  'agent',
  '--name',
  'claude-code',
  '--model',
  'claude-opus-5-5',
];
const CLOUD_AGENT = [
  '--actor',
  'agent',
  '--name',
  'cloud-agent',
  '--model',
  'claude-sonnet-5-5',
];
const ITEM = ['--item', 'CU-42'];
const PASS = ['--', process.execPath, '-e', 'process.exit(0)'];
const FAIL = ['--', process.execPath, '-e', 'process.exit(1)'];

const SECRET_ANTHROPIC = `sk-ant-${'a1B2'.repeat(10)}`;
const SECRET_GITHUB = `ghp_${'Z9y8'.repeat(9)}`;

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'init.defaultBranch=main',
      ...args,
    ],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'] }
  )
    .toString()
    .trim();
}

interface World {
  root: string;
  local: string;
  cloud: string;
  storeLocal: string;
  storeCloud: string;
}

function buildWorld(): World {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'continuity-'))
  );
  git(root, 'init', '--bare', 'shop.git');
  git(root, 'init', '--bare', 'handovers.git');
  git(root, 'clone', path.join(root, 'shop.git'), 'local');
  const local = path.join(root, 'local');
  fs.writeFileSync(path.join(local, 'app.ts'), 'export const total = 1;\n');
  fs.writeFileSync(
    path.join(local, 'AGENTS.md'),
    '# Rules\nAgents never push.\n'
  );
  git(local, 'add', '.');
  git(local, 'commit', '-m', 'init');
  git(local, 'push', '-u', 'origin', 'main');
  git(root, 'clone', path.join(root, 'shop.git'), 'cloud');
  git(root, 'clone', path.join(root, 'handovers.git'), 'store-local');
  const storeLocal = path.join(root, 'store-local');
  fs.writeFileSync(path.join(storeLocal, 'README.md'), '# Handovers\n');
  git(storeLocal, 'add', '.');
  git(storeLocal, 'commit', '-m', 'init');
  git(storeLocal, 'push', '-u', 'origin', 'main');
  git(root, 'clone', path.join(root, 'handovers.git'), 'store-cloud');
  return {
    root,
    local,
    cloud: path.join(root, 'cloud'),
    storeLocal,
    storeCloud: path.join(root, 'store-cloud'),
  };
}

let clock = Date.parse('2026-12-02T09:00:00.000Z');

function cli(input: {
  cwd: string;
  store?: string;
  args: string[];
  gitExec?: GitExec;
}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runContinuity({
    args: input.args,
    env: input.store ? { TLS_HANDOVER_STORE: input.store } : {},
    cwd: input.cwd,
    now: () => new Date((clock += 60_000)),
    out: (t) => out.push(t),
    err: (t) => err.push(t),
    gitExec: input.gitExec,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function ok(result: ReturnType<typeof cli>) {
  if (result.code !== 0)
    throw new Error(`exit ${result.code}: ${result.err}\n${result.out}`);
  return result;
}

const local = (w: World, args: string[], gitExec?: GitExec) =>
  cli({ cwd: w.local, store: w.storeLocal, args, gitExec });
const cloud = (w: World, args: string[]) =>
  cli({ cwd: w.cloud, store: w.storeCloud, args });

function recordPath(store: string): string {
  const [owner] = fs
    .readdirSync(store)
    .filter((d) => !d.startsWith('.') && d !== 'README.md');
  return path.join(store, owner, 'shop', 'CU-42.md');
}

function recordJson(store: string) {
  const text = fs.readFileSync(recordPath(store), 'utf8');
  return JSON.parse(
    text.slice(
      text.indexOf('{', text.indexOf('```json tls-continuity')),
      text.lastIndexOf('}') + 1
    )
  );
}

/** Local work: S1 done and verified, S2 in progress, next action recorded. */
function seed(w: World, gitExec?: GitExec) {
  const run = (args: string[]) => ok(local(w, args, gitExec));
  run([
    'init',
    ...ITEM,
    '--title',
    'Checkout totals',
    '--goal',
    'Customers see the right total',
    ...HUMAN,
  ]);
  run([
    'slice',
    ...ITEM,
    '--slice',
    'S1',
    '--title',
    'Total endpoint',
    ...HUMAN,
  ]);
  run([
    'slice',
    ...ITEM,
    '--slice',
    'S2',
    '--title',
    'Total in the UI',
    '--depends',
    'S1',
    ...HUMAN,
  ]);
  run(['transition', ...ITEM, '--slice', 'S1', '--to', 'approved', ...HUMAN]);
  run(['transition', ...ITEM, '--slice', 'S2', '--to', 'approved', ...HUMAN]);
  run([
    'transition',
    ...ITEM,
    '--slice',
    'S1',
    '--to',
    'in-progress',
    '--position',
    'endpoint stubbed',
    ...LOCAL_AGENT,
  ]);
  fs.writeFileSync(
    path.join(w.local, 'app.ts'),
    'export const total = (a: number, b: number) => a + b;\n'
  );
  git(w.local, 'commit', '-am', 'feat: total endpoint');
  git(w.local, 'push');
  run(['evidence', ...ITEM, '--slice', 'S1', ...LOCAL_AGENT, ...PASS]);
  run([
    'transition',
    ...ITEM,
    '--slice',
    'S1',
    '--to',
    'completed-unverified',
    ...LOCAL_AGENT,
  ]);
  run([
    'transition',
    ...ITEM,
    '--slice',
    'S1',
    '--to',
    'verified',
    ...LOCAL_AGENT,
  ]);
  run([
    'transition',
    ...ITEM,
    '--slice',
    'S2',
    '--to',
    'in-progress',
    '--position',
    'TotalBadge renders; wiring to /api/total next',
    ...LOCAL_AGENT,
  ]);
  run([
    'note',
    ...ITEM,
    '--kind',
    'next',
    '--text',
    'Wire TotalBadge to /api/total',
    ...LOCAL_AGENT,
  ]);
  run([
    'note',
    ...ITEM,
    '--kind',
    'decision',
    '--text',
    'Compute totals on the server',
    '--rationale',
    'one source of truth',
    '--rejected',
    'sum on the client',
    ...LOCAL_AGENT,
  ]);
}

/** The human sends the store: commit and push in the handover repository. */
function humanPushesStore(store: string, branch?: string) {
  if (branch) git(store, 'checkout', '-b', branch);
  git(store, 'add', '.');
  git(store, 'commit', '-m', 'handover');
  git(store, 'push', '-u', 'origin', branch ?? 'main');
}

/** Local prepares for cloud, the human pushes, the cloud side pulls. */
function localToCloud(w: World) {
  seed(w);
  const prepared = ok(
    local(w, [
      'prepare',
      ...ITEM,
      '--from',
      'local',
      '--to',
      'cloud',
      ...LOCAL_AGENT,
    ])
  );
  humanPushesStore(w.storeLocal);
  git(w.cloud, 'pull');
  git(w.storeCloud, 'pull');
  return prepared;
}

describe('continuity: git stays read-only', () => {
  it.each([
    ['add', '.'],
    ['commit', '-m', 'x'],
    ['push'],
    ['fetch'],
    ['pull'],
    ['reset', '--hard'],
    ['checkout', 'main'],
    ['stash'],
    ['remote', 'add', 'x', 'y'],
    ['worktree', 'add', 'x'],
    ['diff', '--output=/tmp/x'],
    ['cat-file', '-p', 'HEAD'],
  ])('refuses git %s', (...args) => {
    expect(() => assertReadOnlyGit(args)).toThrow(/read-only git only/);
  });

  it('runs only read-only git through a whole handover and never commits to the store', () => {
    const w = buildWorld();
    const calls: string[][] = [];
    const recording: GitExec = (input) => {
      calls.push(input.args);
      return defaultGitExec(input);
    };
    const storeCommits = git(w.storeLocal, 'rev-list', '--count', 'HEAD');
    seed(w, recording);
    ok(
      local(
        w,
        [
          'prepare',
          ...ITEM,
          '--from',
          'local',
          '--to',
          'cloud',
          ...LOCAL_AGENT,
        ],
        recording
      )
    );
    ok(local(w, ['receive', ...ITEM], recording));

    const used = new Set(calls.map((c) => c[0]));
    for (const sub of used) {
      expect([
        'rev-parse',
        'rev-list',
        'status',
        'ls-files',
        'diff',
        'remote',
        'worktree',
        'cat-file',
        'merge-base',
        'log',
      ]).toContain(sub);
    }
    expect(git(w.storeLocal, 'rev-list', '--count', 'HEAD')).toBe(storeCommits);
    expect(git(w.storeLocal, 'status', '--porcelain')).toContain('??');
  });
});

describe('continuity: evidence cannot be used to get round the harness', () => {
  it.each([
    [['git', 'push']],
    [['git', 'commit', '-m', 'x']],
    [['rtk', 'git', 'push']],
    [['gh', 'pr', 'merge']],
    [['npm', 'publish']],
    [['pnpm', 'publish']],
    [['docker', 'push', 'image']],
    [['sh', '-c', 'git push']],
    [['bash', '-c', 'npm test']],
  ])('refuses %j', (argv) => {
    expect(() => assertEvidenceCommand(argv)).toThrow(/refused/);
  });

  it.each([
    [['npm', 'test']],
    [['pnpm', 'run', 'check-types']],
    [['git', 'diff', '--check']],
    [['rtk', 'vitest', 'run']],
    [['bash', 'scripts/validate-skills.sh']],
  ])('allows the check %j', (argv) => {
    expect(() => assertEvidenceCommand(argv)).not.toThrow();
  });

  it('refuses "evidence -- git push" without pushing or writing the record', () => {
    const w = buildWorld();
    seed(w);
    fs.writeFileSync(path.join(w.local, 'app.ts'), 'export const total = 2;\n');
    git(w.local, 'commit', '-am', 'unpushed work');
    const remoteBefore = git(
      w.root,
      '--git-dir',
      'shop.git',
      'rev-parse',
      'main'
    );
    const revisionBefore = recordJson(w.storeLocal).revision;

    const result = local(w, [
      'evidence',
      ...ITEM,
      '--slice',
      'S2',
      ...LOCAL_AGENT,
      '--',
      'git',
      'push',
    ]);

    expect(result.code).toBe(2);
    expect(result.err).toContain('refused');
    expect(git(w.root, '--git-dir', 'shop.git', 'rev-parse', 'main')).toBe(
      remoteBefore
    );
    expect(recordJson(w.storeLocal).revision).toBe(revisionBefore);
  });
});

describe('continuity: handover between local and cloud', () => {
  it('local prepares a handover to cloud, and the cloud agent verifies and resumes from it', () => {
    const w = buildWorld();
    const prepared = localToCloud(w);
    expect(prepared.out).toContain('Nothing has been sent');
    expect(prepared.out).toContain('agents never push');
    // The receiver may have no slash commands.
    expect(prepared.out).toContain('handover-resume skill with get_skills');
    expect(prepared.out).not.toContain('/tls:');

    const received = cloud(w, ['receive', ...ITEM]);
    expect(received.code).toBe(0);
    expect(received.out).toContain('No material discrepancies');
    expect(received.out).toContain(
      'All verified slices have evidence for this code'
    );

    const status = JSON.parse(ok(cloud(w, ['status', ...ITEM, '--json'])).out);
    expect(status.nextSlice).toEqual({
      id: 'S2',
      title: 'Total in the UI',
      status: 'in-progress',
      position: 'TotalBadge renders; wiring to /api/total next',
    });
    expect(
      status.slices.find((s: { id: string }) => s.id === 'S1')
    ).toMatchObject({ status: 'verified', evidence: 'current' });
    expect(status.canResume).toBe(true);
    expect(status.discrepancies).toEqual([]);
    expect(recordJson(w.storeCloud).transfer).toMatchObject({
      status: 'prepared',
      from: 'local',
      to: 'cloud',
    });
  });

  it('cloud prepares a handover back to local, and local accepts it only after comparing', () => {
    const w = buildWorld();
    localToCloud(w);
    git(w.cloud, 'checkout', '-b', 'feat/total-ui');
    fs.writeFileSync(
      path.join(w.cloud, 'badge.ts'),
      'export const badge = "total";\n'
    );
    git(w.cloud, 'add', '.');
    git(w.cloud, 'commit', '-m', 'feat: badge');
    git(w.cloud, 'push', '-u', 'origin', 'feat/total-ui');
    ok(
      cloud(w, ['evidence', ...ITEM, '--slice', 'S2', ...CLOUD_AGENT, ...PASS])
    );
    ok(
      cloud(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S2',
        '--to',
        'completed-unverified',
        ...CLOUD_AGENT,
      ])
    );
    ok(
      cloud(w, [
        'note',
        ...ITEM,
        '--kind',
        'next',
        '--text',
        'Verify S2 locally and open the PR',
        ...CLOUD_AGENT,
      ])
    );
    ok(
      cloud(w, [
        'prepare',
        ...ITEM,
        '--from',
        'cloud',
        '--to',
        'local',
        ...CLOUD_AGENT,
      ])
    );
    humanPushesStore(w.storeCloud, 'handover/CU-42');

    git(w.storeLocal, 'fetch');
    const relative = path.relative(w.storeLocal, recordPath(w.storeLocal));
    const incoming = path.join(w.root, 'incoming.md');
    fs.writeFileSync(
      incoming,
      git(w.storeLocal, 'show', `origin/handover/CU-42:${relative}`) + '\n'
    );
    git(w.local, 'fetch');
    git(w.local, 'checkout', 'feat/total-ui');

    const before = fs.readFileSync(recordPath(w.storeLocal), 'utf8');
    const dryRun = ok(local(w, ['receive', ...ITEM, '--file', incoming]));
    expect(dryRun.out).toContain('Incoming record: fresh');
    expect(dryRun.out).toContain('Nothing written');
    expect(fs.readFileSync(recordPath(w.storeLocal), 'utf8')).toBe(before);

    ok(
      local(w, ['receive', ...ITEM, '--file', incoming, '--accept', ...HUMAN])
    );
    const accepted = recordJson(w.storeLocal);
    expect(accepted.transfer).toMatchObject({ from: 'cloud', to: 'local' });
    expect(accepted.provenance.at(-1).change).toBe(
      'handover received and accepted'
    );
    const status = JSON.parse(ok(local(w, ['status', ...ITEM, '--json'])).out);
    expect(
      status.slices.find((s: { id: string }) => s.id === 'S2')
    ).toMatchObject({ status: 'completed-unverified', evidence: 'current' });
    expect(status.nextAction).toBe('Verify S2 locally and open the PR');
  });

  it('refuses a stale record and leaves the newer one untouched', () => {
    const w = buildWorld();
    seed(w);
    const older = path.join(w.root, 'older.md');
    fs.copyFileSync(recordPath(w.storeLocal), older);
    ok(
      local(w, [
        'note',
        ...ITEM,
        '--kind',
        'feedback',
        '--text',
        'Keep the badge small',
        '--author',
        'tech-lead',
        ...LOCAL_AGENT,
      ])
    );
    const newer = fs.readFileSync(recordPath(w.storeLocal));

    const result = local(w, [
      'receive',
      ...ITEM,
      '--file',
      older,
      '--accept',
      ...HUMAN,
    ]);
    expect(result.code).toBe(3);
    expect(result.out).toContain('stale');
    expect(fs.readFileSync(recordPath(w.storeLocal)).equals(newer)).toBe(true);
  });

  it('refuses the record of another work item, also when the store has none', () => {
    const w = buildWorld();
    seed(w);
    const incoming = path.join(w.root, 'incoming.md');
    fs.copyFileSync(recordPath(w.storeLocal), incoming);
    const wrong = path.join(path.dirname(recordPath(w.storeLocal)), 'CU-99.md');
    const receive = (...more: string[]) =>
      local(w, ['receive', '--item', 'CU-99', ...more]);

    const result = receive('--file', incoming, '--accept', ...HUMAN);
    expect(result.code).toBe(4);
    expect(result.out).toContain('is for CU-42, not for CU-99');
    expect(result.out).toContain('Nothing was written');
    expect(fs.existsSync(wrong)).toBe(false);

    fs.copyFileSync(incoming, wrong);
    expect(receive().code).toBe(4);
  });

  it('stops for a human when two sides changed the same revision', () => {
    const w = buildWorld();
    localToCloud(w);
    ok(
      cloud(w, [
        'note',
        ...ITEM,
        '--kind',
        'risk',
        '--text',
        'cloud-side change',
        ...CLOUD_AGENT,
      ])
    );
    ok(
      local(w, [
        'note',
        ...ITEM,
        '--kind',
        'risk',
        '--text',
        'local-side change',
        ...LOCAL_AGENT,
      ])
    );
    const result = local(w, [
      'receive',
      ...ITEM,
      '--file',
      recordPath(w.storeCloud),
      '--accept',
      ...HUMAN,
    ]);
    expect(result.code).toBe(4);
    expect(result.out).toContain('conflict');
  });

  it('refuses to write while the store clone is behind its fetched remote', () => {
    const w = buildWorld();
    localToCloud(w);
    ok(
      local(w, [
        'note',
        ...ITEM,
        '--kind',
        'risk',
        '--text',
        'Rounding rules unclear',
        ...LOCAL_AGENT,
      ])
    );
    humanPushesStore(w.storeLocal);
    git(w.storeCloud, 'fetch');
    const cloudRecord = fs.readFileSync(recordPath(w.storeCloud), 'utf8');

    const write = cloud(w, [
      'note',
      ...ITEM,
      '--kind',
      'risk',
      '--text',
      'Older view',
      ...CLOUD_AGENT,
    ]);
    const status = cloud(w, ['status', ...ITEM]);

    expect(write.code).toBe(3);
    expect(write.err).toContain('pull');
    expect(fs.readFileSync(recordPath(w.storeCloud), 'utf8')).toBe(cloudRecord);
    expect(status.out).toContain('behind');
  });

  it("stops when the sender's uncommitted work did not travel", () => {
    const w = buildWorld();
    seed(w);
    fs.writeFileSync(
      path.join(w.local, 'wip.ts'),
      'export const wip = true;\n'
    );
    ok(
      local(w, [
        'prepare',
        ...ITEM,
        '--from',
        'local',
        '--to',
        'cloud',
        ...LOCAL_AGENT,
      ])
    );
    humanPushesStore(w.storeLocal);
    git(w.cloud, 'pull');
    git(w.storeCloud, 'pull');

    const result = cloud(w, ['receive', ...ITEM]);
    expect(result.code).toBe(5);
    expect(result.out).toContain(
      'uncommitted changes that are not in this repository'
    );
  });

  it("stops when the record's base commit was never pushed", () => {
    const w = buildWorld();
    seed(w);
    fs.writeFileSync(path.join(w.local, 'app.ts'), 'export const total = 2;\n');
    git(w.local, 'commit', '-am', 'local only');
    ok(
      local(w, [
        'prepare',
        ...ITEM,
        '--from',
        'local',
        '--to',
        'cloud',
        ...LOCAL_AGENT,
      ])
    );
    humanPushesStore(w.storeLocal);
    git(w.cloud, 'pull');
    git(w.storeCloud, 'pull');

    const result = cloud(w, ['receive', ...ITEM]);
    expect(result.code).toBe(5);
    expect(result.out).toContain('is not in this repository');
  });
});

describe('continuity: resuming and reporting', () => {
  it('a fresh session resumes from the store and git alone, without writing', () => {
    const w = buildWorld();
    seed(w);
    const before = fs.readFileSync(recordPath(w.storeLocal), 'utf8');
    const status = ok(local(w, ['status', ...ITEM]));
    expect(status.out).toContain(
      'Next slice: S2 (in-progress) at: TotalBadge renders; wiring to /api/total next'
    );
    expect(status.out).toContain('Next action: Wire TotalBadge to /api/total');
    expect(status.out).toContain('Can resume: yes');
    expect(fs.readFileSync(recordPath(w.storeLocal), 'utf8')).toBe(before);
  });

  it('never marks a slice verified without passing evidence on the current code', () => {
    const w = buildWorld();
    ok(
      local(w, [
        'init',
        ...ITEM,
        '--title',
        'Totals',
        '--goal',
        'Right totals',
        ...HUMAN,
      ])
    );
    ok(
      local(w, [
        'slice',
        ...ITEM,
        '--slice',
        'S1',
        '--title',
        'Endpoint',
        ...HUMAN,
      ])
    );
    ok(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'approved',
        ...HUMAN,
      ])
    );
    ok(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'in-progress',
        '--position',
        'start',
        ...LOCAL_AGENT,
      ])
    );
    ok(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'completed-unverified',
        ...LOCAL_AGENT,
      ])
    );

    expect(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'verified',
        ...LOCAL_AGENT,
      ]).err
    ).toContain('has none evidence');
    expect(
      local(w, ['evidence', ...ITEM, '--slice', 'S1', ...LOCAL_AGENT, ...FAIL])
        .code
    ).toBe(1);
    expect(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'verified',
        ...LOCAL_AGENT,
      ]).err
    ).toContain('has failed evidence');
    ok(
      local(w, ['evidence', ...ITEM, '--slice', 'S1', ...LOCAL_AGENT, ...PASS])
    );
    fs.writeFileSync(path.join(w.local, 'app.ts'), 'export const total = 3;\n');
    expect(
      local(w, [
        'transition',
        ...ITEM,
        '--slice',
        'S1',
        '--to',
        'verified',
        ...LOCAL_AGENT,
      ]).err
    ).toContain('has stale evidence');

    const status = JSON.parse(ok(local(w, ['status', ...ITEM, '--json'])).out);
    expect(status.slices[0]).toMatchObject({
      status: 'completed-unverified',
      evidence: 'stale',
    });
  });

  it('records plan approval only from a human', () => {
    const w = buildWorld();
    seed(w);
    expect(
      local(w, [
        'plan',
        ...ITEM,
        '--path',
        'app.ts',
        '--version',
        'v1',
        ...LOCAL_AGENT,
      ]).err
    ).toContain('only a human');
    ok(
      local(w, [
        'plan',
        ...ITEM,
        '--path',
        'app.ts',
        '--version',
        'v1',
        ...HUMAN,
      ])
    );
    expect(recordJson(w.storeLocal).plan).toMatchObject({
      path: 'app.ts',
      version: 'v1',
      approvedBy: 'tech-lead',
    });
  });
});

describe('continuity: sensitive data and the store', () => {
  function addSecrets(w: World) {
    fs.writeFileSync(
      path.join(w.local, '.env'),
      `ANTHROPIC_API_KEY=${SECRET_ANTHROPIC}\n`
    );
    fs.mkdirSync(path.join(w.local, 'certs'));
    fs.writeFileSync(
      path.join(w.local, 'certs', 'dev.pem'),
      '-----BEGIN PRIVATE KEY-----\nabc\n'
    );
    fs.writeFileSync(
      path.join(w.local, 'config.ts'),
      `export const token = "${SECRET_GITHUB}";\n`
    );
  }

  it('lists sensitive files for exclusion and never prints or stores their values', () => {
    const w = buildWorld();
    seed(w);
    addSecrets(w);
    const scan = ok(local(w, ['scan']));
    expect(scan.out).toContain('.env (env-file)');
    expect(scan.out).toContain('.env:1 (anthropic-key)');
    expect(scan.out).toContain('certs/dev.pem (key-file)');
    expect(scan.out).toContain('config.ts:1 (github-token)');

    const prepared = ok(
      local(w, [
        'prepare',
        ...ITEM,
        '--from',
        'local',
        '--to',
        'cloud',
        ...LOCAL_AGENT,
      ])
    );
    const stored = fs.readFileSync(recordPath(w.storeLocal), 'utf8');
    for (const text of [scan.out, prepared.out, stored]) {
      expect(text).not.toContain(SECRET_ANTHROPIC);
      expect(text).not.toContain(SECRET_GITHUB);
    }
    expect(prepared.out).toContain('certs/dev.pem (key-file)');
    expect(recordJson(w.storeLocal).transfer.excluded).toEqual(
      expect.arrayContaining([
        { path: 'config.ts', rule: 'github-token' },
        { path: '.env', rule: 'env-file' },
      ])
    );
  });

  it('refuses to write a record that contains a secret', () => {
    const w = buildWorld();
    seed(w);
    const before = fs.readFileSync(recordPath(w.storeLocal), 'utf8');
    const result = local(w, [
      'note',
      ...ITEM,
      '--kind',
      'decision',
      '--text',
      `use ${SECRET_GITHUB}`,
      ...LOCAL_AGENT,
    ]);
    expect(result.code).toBe(1);
    expect(result.err).toContain('github-token');
    expect(result.err).not.toContain(SECRET_GITHUB);
    expect(fs.readFileSync(recordPath(w.storeLocal), 'utf8')).toBe(before);
  });

  it('refuses a store inside the project, under .ai, or not given at all', () => {
    const w = buildWorld();
    const inside = path.join(w.local, 'handovers');
    fs.mkdirSync(inside);
    git(inside, 'init');
    expect(
      cli({ cwd: w.local, store: inside, args: ['status', ...ITEM] }).err
    ).toContain('outside the project');

    const underAi = path.join(w.root, '.ai', 'handovers');
    fs.mkdirSync(underAi, { recursive: true });
    git(underAi, 'init');
    expect(
      cli({ cwd: w.local, store: underAi, args: ['status', ...ITEM] }).err
    ).toContain('under a .ai folder');

    const none = cli({ cwd: w.local, args: ['status', ...ITEM] });
    expect(none.code).toBe(2);
    expect(none.err).toContain('TLS_HANDOVER_STORE');
  });
});
