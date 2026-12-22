/**
 * @jest-environment node
 */
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { KiService } from '../../lib/ki/ki-service';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

// A maintainer skill (.ai/maintainer/skills) is loaded like every skill,
// through get_skills, but only by its exact name and only where that folder
// exists: a clone of the toolbox. It is never listed or offered.
describe('a maintainer skill is served by exact name only', () => {
  const clone = path.resolve(__dirname, '../../../../..');
  const NAME = 'competitive-analysis';

  const serverAt = (root: string) => {
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
    const fsService = new FileSystemService(root);
    const handlers = new Handlers(
      fsService,
      telemetry,
      new AlignmentService(root),
      new KiService()
    );
    return { fsService, handlers };
  };

  it.each(['get_skills', 'get_skill'])('%s returns it', async (tool) => {
    const res = await serverAt(clone).handlers.handleGetSkill(tool, {
      skillName: NAME,
    });
    expect(res.content[0].text).toContain('# Competitive Analysis');
    expect(res.isError).toBe(false);
  });

  it('is not listed, not a prompt, and not read as a shipped skill', async () => {
    const { fsService, handlers } = serverAt(clone);
    expect((await handlers.handleListSkills()).content[0].text).not.toContain(
      NAME
    );
    const { prompts } = await handlers.handleListPrompts();
    expect(prompts.map((p) => p.name)).not.toContain(NAME);
    expect(await fsService.readSkill(NAME)).toBeNull();
    expect(await fsService.readSkill(NAME, 'workflow')).toBeNull();
    expect(fsService.getSearchDirs().join()).not.toContain('maintainer');
  });

  it('is not found where the folder is absent (the npm package)', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'no-maintainer-'));
    try {
      await fs.mkdir(path.join(root, '.ai', 'skills'), { recursive: true });
      const res = await serverAt(root).handlers.handleGetSkill('get_skills', {
        skillName: NAME,
      });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain(`Skill file "${NAME}" not found`);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
