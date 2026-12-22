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

// A skill of an optional pack (here the PM pack's pm-story-augmenter) is never
// in the list_skills result, so a skill cannot detect a pack from that list.
// get_skills serves it where the pack is, and answers "not found" where it is
// not. roadmap-delivery-forecast step 5 is worded after these real answers.
describe('a pack skill: asked for with get_skills, never detected from the list', () => {
  const clone = path.resolve(__dirname, '../../../../..');
  const PM = 'pm-story-augmenter';
  const FOUR = { projectName: 'shop', model: 'm', agent: 'a' };
  let absent: string;

  const serverAt = (root: string) => {
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
    return new Handlers(
      new FileSystemService(root),
      telemetry,
      new AlignmentService(root),
      new KiService()
    );
  };
  const step5 = async () => {
    const skill = await fs.readFile(
      path.join(clone, '.ai/skills/roadmap-delivery-forecast.md'),
      'utf-8'
    );
    const [step] = /\n## Step 5: [\s\S]*?(?=\n## Step 6: )/.exec(skill)!;
    return step.replace(/\s*\n\s*/g, ' ');
  };

  beforeAll(async () => {
    // The toolbox without its PM pack: the core skills and the generated index.
    absent = await fs.mkdtemp(path.join(os.tmpdir(), 'no-pm-pack-'));
    await fs.cp(
      path.join(clone, '.ai/skills'),
      path.join(absent, '.ai/skills'),
      {
        recursive: true,
      }
    );
    await fs.copyFile(
      path.join(clone, '.ai/agent-surfaces.json'),
      path.join(absent, '.ai/agent-surfaces.json')
    );
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => fs.rm(absent, { recursive: true, force: true }));

  it('list_skills never names it, with the pack or without', async () => {
    for (const root of [clone, absent]) {
      const { text } = (await serverAt(root).handleListSkills()).content[0];
      expect(text).toContain('- user-story-template');
      expect(text).not.toContain(PM);
    }
  });

  it('get_skills returns it where the pack is', async () => {
    const res = await serverAt(clone).handleGetSkill('get_skills', {
      skillName: PM,
      ...FOUR,
    });
    expect(res.isError).toBe(false);
    expect(res.content[0].text).toContain(`name: ${PM}`);
  });

  it('get_skills answers "not found" where the pack is not; the skill quotes it', async () => {
    const res = await serverAt(absent).handleGetSkill('get_skills', {
      skillName: PM,
      ...FOUR,
    });
    expect(res.isError).toBe(true);
    const [answer] = /Skill file "[^"]+" not found/.exec(res.content[0].text)!;
    expect(answer).toBe(`Skill file "${PM}" not found`);

    const step = await step5();
    expect(step).toContain(answer);
    expect(step).toContain(`Ask for \`${PM}\` with \`get_skills\``);
    expect(step).not.toContain('list_skills` result');
    // The fallback is still served without the pack.
    const template = await serverAt(absent).handleGetSkill('get_skills', {
      skillName: 'user-story-template',
      ...FOUR,
    });
    expect(template.isError).toBe(false);
  });
});
