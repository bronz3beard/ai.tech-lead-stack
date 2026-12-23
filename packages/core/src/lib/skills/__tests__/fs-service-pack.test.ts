import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { FileSystemService } from '../fs-service';
import { findRepoRoot } from '../repo-root';
import { encodePack, readSources } from '../skill-pack';

const clone = findRepoRoot(__dirname);
// zlib and the file reads share Node's four pool threads with the other suites.
jest.setTimeout(30_000);
const scratch = () => fs.mkdtemp(path.join(os.tmpdir(), 'tls-fs-pack-'));

describe('FileSystemService and the skill pack', () => {
  it('serves skills from a package that holds the pack and no skill file', async () => {
    const root = await scratch();
    await fs.mkdir(path.join(root, '.ai'));
    await fs.cp(
      path.join(clone, '.agents/workflows'),
      path.join(root, '.agents/workflows'),
      { recursive: true }
    );
    await fs.writeFile(
      path.join(root, '.ai/skills.pack'),
      await encodePack(await readSources(clone))
    );

    expect(findRepoRoot(path.join(root, '.agents'))).toBe(root);
    const service = new FileSystemService(root);
    expect(service.getRepoRoot()).toBe(root);
    expect((await service.readSkill('ask'))?.content).toContain('name: ask');
    expect((await service.readSkill('pm-story-augmenter'))?.content).toContain(
      'name: pm-story-augmenter'
    );
    const listed = await service.getDynamicSkills();
    expect(listed.get('ask')).toMatchObject({ type: 'skill' });
    expect(listed.get('ask')?.description).not.toMatch(/^Reads the content/);
  });

  it('serves a tree that holds only the files the live site traces', async () => {
    // apps/dashboard/next.config.ts outputFileTracingIncludes: skill, policy
    // and workflow .md files, with no pack and no package.json.
    const root = await scratch();
    const traced = [
      '.ai/skills/aristotle-maieutic-engine.md',
      '.ai/skills/ask.md',
      '.agents/workflows/code-review.md',
    ];
    for (const file of traced) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.copyFile(path.join(clone, file), path.join(root, file));
    }

    const service = new FileSystemService(root);
    expect(service.getRepoRoot()).toBe(root);
    const engine = await service.readSkill('aristotle-maieutic-engine');
    expect(engine?.content).toContain('name: aristotle-maieutic-engine');
    expect((await service.getDynamicSkills()).has('ask')).toBe(true);
    const launcher = await service.readSkill('code-review', 'workflow');
    expect(launcher?.content).toContain('get_skills');
  });
});
