/**
 * @jest-environment node
 */
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { readInstalledPacks, takeUpgradeNote } from '../../lib/install-record';
import { KiService } from 'knowledge-items';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

// A skill of an optional pack (here the PM pack's pm-story-augmenter) is in the
// list_skills result only on a computer where that pack is installed.
// get_skills serves it wherever its file is, and answers "not found" where it
// is not. roadmap-delivery-forecast step 5 is worded after these real answers.
describe('a pack skill: listed with its pack, asked for with get_skills', () => {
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

  it('list_skills hides internal skills and optional packs, while get_skills still loads them', async () => {
    for (const root of [clone, absent]) {
      const { text } = (await serverAt(root).handleListSkills()).content[0];
      expect(text).not.toContain('- user-story-template');
      expect(text).not.toContain(PM);
      expect(text).not.toContain('- ui-spec-generator');
      expect(text).toMatch(
        /\nMore in packs: `init --design` \/ `--pm` \/ `--hr`$/
      );
    }
  });

  it('list_skills says what each skill is, and prints no folder path', async () => {
    const { text } = (await serverAt(clone).handleListSkills()).content[0];
    const paths = text.match(/\S*\.ai\/\S*/g) ?? [];
    expect(`list_skills printed ${paths.join(' ')}`).toBe(
      'list_skills printed '
    );
    expect(text).toMatch(/^Available skills \(packs: developer\):$/m);
    expect(text).toMatch(
      /^- planning-expert \[modes: [^\]]+\] \[cost: ~\d+ tokens\] {2}\(also: plan\) · Planning · developer pack · for pm, developer/m
    );
  });

  it('list_skills names it once the PM pack is installed', async () => {
    jest.mocked(readInstalledPacks).mockResolvedValueOnce(['developer', 'pm']);
    const { text } = (await serverAt(clone).handleListSkills()).content[0];
    expect(text).toMatch(
      /^- pm-story-augmenter .* · Product managers · pm pack · for pm/m
    );
    expect(text).toMatch(/\nMore in packs: `init --design` \/ `--hr`$/);
  });

  it('the note an upgrade left is added to the first answer of each tool', async () => {
    jest.mocked(takeUpgradeNote).mockResolvedValueOnce('UPGRADE NOTE');
    const listed = (await serverAt(clone).handleListSkills()).content[0].text;
    expect(listed).toMatch(/\n\nUPGRADE NOTE$/);
    const again = (await serverAt(clone).handleListSkills()).content[0].text;
    expect(again).not.toContain('UPGRADE NOTE');

    jest.mocked(takeUpgradeNote).mockResolvedValueOnce('UPGRADE NOTE');
    const res = await serverAt(clone).handleGetSkill('get_skills', {
      skillName: 'ask',
      ...FOUR,
    });
    expect(res.content[0].text).toMatch(/\n\nUPGRADE NOTE$/);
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
    expect(step).toContain('only where that pack is installed');
    // The fallback is still served without the pack.
    const template = await serverAt(absent).handleGetSkill('get_skills', {
      skillName: 'user-story-template',
      ...FOUR,
    });
    expect(template.isError).toBe(false);
  });

  it('get_skills loads an internal skill that list_skills hides', async () => {
    const result = await serverAt(clone).handleGetSkill('get_skills', {
      skillName: 'user-story-template',
      ...FOUR,
    });

    expect(result.isError).toBe(false);
    expect(result.content[0].text).toContain('name: user-story-template');
  });
});
