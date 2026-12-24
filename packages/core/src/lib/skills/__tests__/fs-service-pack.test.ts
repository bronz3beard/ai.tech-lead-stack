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
  });

  it('serves a tree with some skill and workflow files, no pack and no package.json', async () => {
    const root = await scratch();
    const present = [
      '.ai/skills/aristotle-maieutic-engine.md',
      '.ai/skills/ask.md',
      '.agents/workflows/code-review.md',
    ];
    for (const file of present) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.copyFile(path.join(clone, file), path.join(root, file));
    }

    const service = new FileSystemService(root);
    expect(service.getRepoRoot()).toBe(root);
    const engine = await service.readSkill('aristotle-maieutic-engine');
    expect(engine?.content).toContain('name: aristotle-maieutic-engine');
    expect((await service.readSkill('ask'))?.content).toContain('name: ask');
    const launcher = await service.readSkill('code-review', 'workflow');
    expect(launcher?.content).toContain('get_skills');
  });
});
