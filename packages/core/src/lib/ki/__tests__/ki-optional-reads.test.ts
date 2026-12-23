/**
 * @jest-environment node
 *
 * Knowledge items are optional: a hook that reads one treats a bad KI_HOME
 * as "no item" with one stderr line, and never stops the skill call.
 */
import * as fs from 'fs';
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
      { loadGraph: async () => graph } as unknown as FileSystemService,
      new KiService()
    );
    try {
      await expect(
        hooks.evaluateHooks('get_skills', { skillName: 'regression-bug-fix' })
      ).resolves.toEqual({ allowed: true });
      expect(errSpy).toHaveBeenCalledTimes(1);
      expect(String(errSpy.mock.calls[0][0])).toMatch(/KI_HOME/);
    } finally {
      errSpy.mockRestore();
    }
  });
});
