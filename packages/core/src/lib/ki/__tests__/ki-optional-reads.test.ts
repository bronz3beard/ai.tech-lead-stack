/**
 * @jest-environment node
 *
 * Knowledge items are optional: a hook that reads one treats a bad KI_HOME,
 * or a store it cannot read, as "no item" with one stderr line, and never
 * stops the skill call. An approval the content has outgrown does not count.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { HookHandlers } from '../../../mcp-server/handlers/hooks';
import type { FileSystemService } from '../../skills/fs-service';
import { KiService } from 'knowledge-items';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const graph = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.ai', 'skills.graph.json'), 'utf-8')
);

describe('hook reads with a bad KI_HOME', () => {
  const originalCwd = process.cwd;
  const savedKiHome = process.env.KI_HOME;

  beforeAll(() => {
    process.cwd = () => REPO_ROOT; // the real .ai/hooks
  });

  afterAll(() => {
    process.cwd = originalCwd;
    if (savedKiHome === undefined) delete process.env.KI_HOME;
    else process.env.KI_HOME = savedKiHome;
  });

  it('a build skill (consumes the plan item) runs, with one stderr line', async () => {
    process.env.KI_HOME = 'relative/store';
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const hooks = new HookHandlers(
      {
        loadGraph: async () => graph,
        getRepoRoot: () => REPO_ROOT,
      } as unknown as FileSystemService,
      new KiService()
    );
    try {
      await expect(
        hooks.evaluateHooks('get_skills', { skillName: 'regression-bug-fix' })
      ).resolves.toEqual({ allowed: true, found: expect.anything() });
      expect(errSpy).toHaveBeenCalledTimes(1);
      expect(String(errSpy.mock.calls[0][0])).toMatch(/KI_HOME/);
    } finally {
      errSpy.mockRestore();
    }
  });

  const hooks = () =>
    new HookHandlers(
      {
        loadGraph: async () => graph,
        getRepoRoot: () => REPO_ROOT,
      } as unknown as FileSystemService,
      new KiService()
    );
  const build = () =>
    hooks().evaluateHooks('get_skills', { skillName: 'regression-bug-fix' });

  it('a store that cannot be read reads as no item, with one stderr line', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-optional-'));
    process.env.KI_HOME = path.join(dir, 'a-file');
    fs.writeFileSync(process.env.KI_HOME, 'not a folder');
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(build()).resolves.toEqual({
        allowed: true,
        found: expect.anything(),
      });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an approved plan changed by hand since blocks a build skill', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-optional-'));
    process.env.KI_HOME = dir;
    try {
      const store = new KiService();
      const plan = { slug: 'plan', summary: 'The plan' };
      const artifacts = [{ name: 'plan.md', content: 'step 1' }];
      await store.upsertKnowledgeItem({ ...plan, artifacts });
      await store.setApproval('plan', 'human-approved', 'owner');
      await expect(build()).resolves.toEqual({
        allowed: true,
        found: expect.anything(),
      });
      fs.writeFileSync(path.join(dir, 'plan/artifacts/plan.md'), 'step 2');
      await expect(build()).resolves.toMatchObject({ allowed: false });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
