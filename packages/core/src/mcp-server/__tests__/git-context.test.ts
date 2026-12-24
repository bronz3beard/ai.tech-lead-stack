/** @jest-environment node */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import {
  agentRepoRoot,
  prNumberFromEnv,
  repoName,
  resolveGitContext,
} from '../git-context';

describe('prNumberFromEnv', () => {
  it('reads the PR number from a GitHub Actions pull-request ref', () => {
    expect(prNumberFromEnv({ GITHUB_REF: 'refs/pull/147/merge' })).toBe(147);
  });

  it('falls back to PR_NUMBER', () => {
    expect(prNumberFromEnv({ PR_NUMBER: '12' })).toBe(12);
  });

  it('returns undefined for branch refs and junk values', () => {
    expect(prNumberFromEnv({ GITHUB_REF: 'refs/heads/main' })).toBeUndefined();
    expect(prNumberFromEnv({ PR_NUMBER: 'abc' })).toBeUndefined();
    expect(prNumberFromEnv({})).toBeUndefined();
  });
});

describe('agentRepoRoot', () => {
  it('is the one folder the editor names', () => {
    expect(agentRepoRoot(['/work/app'])).toBe('/work/app');
  });

  it('is unknown with several folders, even with a start folder (no guessing which one)', () => {
    expect(agentRepoRoot(['/work/api', '/work/web'])).toBeUndefined();
    expect(
      agentRepoRoot(['/work/api', '/work/web'], '/work/api')
    ).toBeUndefined();
  });

  it('prefers the editor folder over the start folder', () => {
    expect(agentRepoRoot(['/work/app'], '/elsewhere')).toBe('/work/app');
  });

  // TEMPORARY: remove with the slm-gate fallback in agentRepoRoot.
  it('TEMPORARY: with no folder named, uses the folder the server started in', () => {
    expect(agentRepoRoot([], '/work/app')).toBe('/work/app');
    expect(agentRepoRoot([])).toBeUndefined();
  });
});

describe('resolveGitContext', () => {
  it('reads the branch with a read-only git call in the given root', async () => {
    const exec = jest.fn().mockResolvedValue('feat/update-metrics\n');

    const ctx = await resolveGitContext({
      env: { PR_NUMBER: '7' },
      root: '/repo',
      exec,
    });

    expect(exec).toHaveBeenCalledWith(['branch', '--show-current'], '/repo');
    expect(ctx).toEqual({ gitBranch: 'feat/update-metrics', prNumber: 7 });
  });

  it('leaves branch and PR empty when the root is unknown, without running git', async () => {
    const exec = jest.fn();

    const ctx = await resolveGitContext({
      env: { PR_NUMBER: '7' },
      root: undefined,
      exec,
    });

    expect(exec).not.toHaveBeenCalled();
    expect(ctx).toEqual({ gitBranch: undefined, prNumber: undefined });
  });

  it('reports no branch for a detached HEAD', async () => {
    const ctx = await resolveGitContext({
      env: {},
      root: '/repo',
      exec: async () => '\n',
    });
    expect(ctx.gitBranch).toBeUndefined();
  });

  it('reports no branch when git fails', async () => {
    const ctx = await resolveGitContext({
      env: {},
      root: '/not-a-repo',
      exec: async () => {
        throw new Error('not a git repository');
      },
    });
    expect(ctx).toEqual({ gitBranch: undefined, prNumber: undefined });
  });

  describe('with real git', () => {
    let repo: string;

    beforeEach(() => {
      repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-git-context-'));
      execFileSync('git', ['init', '-q', '-b', 'feat/first', repo]);
    });

    afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

    it("reads the root's branch, not the server's own folder", async () => {
      const ctx = await resolveGitContext({ env: {}, root: repo });
      expect(ctx.gitBranch).toBe('feat/first');
    });

    it('sees a branch switch on the very next event (no cache)', async () => {
      await resolveGitContext({ env: {}, root: repo });
      // What a branch switch does to HEAD, without a git write.
      fs.writeFileSync(
        path.join(repo, '.git', 'HEAD'),
        'ref: refs/heads/feat/second\n'
      );

      const ctx = await resolveGitContext({ env: {}, root: repo });

      expect(ctx.gitBranch).toBe('feat/second');
    });

    // TEMPORARY: remove with the slm-gate fallback in agentRepoRoot.
    it('TEMPORARY: a start folder that is not a repo gives no branch', async () => {
      const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-not-a-repo-'));
      try {
        const ctx = await resolveGitContext({
          env: {},
          root: agentRepoRoot([], plain),
        });
        expect(ctx.gitBranch).toBeUndefined();
      } finally {
        fs.rmSync(plain, { recursive: true, force: true });
      }
    });
  });
});

describe('repoName', () => {
  it('is the repository folder, from a sub-folder or a linked worktree too', async () => {
    const exec = jest.fn().mockResolvedValue('/work/my-api/.git\n');

    expect(await repoName('/work/my-api-wt-fix/src', exec)).toBe('my-api');
    expect(exec.mock.calls[0][1]).toBe('/work/my-api-wt-fix/src');
  });

  it('names nothing outside git, and for a bare repository', async () => {
    const failing = jest.fn().mockRejectedValue(new Error('not a git repo'));
    expect(await repoName('/home/someone', failing)).toBeUndefined();
    const bare = jest.fn().mockResolvedValue('/srv/app.git\n');
    expect(await repoName('/srv/app.git', bare)).toBeUndefined();
  });
});
