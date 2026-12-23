import * as fs from 'fs';
import * as path from 'path';
import matter from 'gray-matter';

import { FileSystemService } from '../lib/skills/fs-service';
import { renderLauncher } from '../lib/skills/launcher-stub';

// Launchers are written by `npm run generate:registry` and hold no skill text.
const repoRoot = path.resolve(__dirname, '../../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const launchers = ['workflows', 'pm-workflows', 'hr-workflows'].flatMap((dir) =>
  fs
    .readdirSync(path.join(repoRoot, '.agents', dir))
    .map((file) => `.agents/${dir}/${file}`)
);
const skillOf = (text: string) => /skillName: "([^"]+)"/.exec(text)?.[1] ?? '';

describe('generated launchers', () => {
  it('every launcher matches the generated launcher', () => {
    const differ = launchers.filter((file) => {
      const text = read(file);
      const frontmatter = /^---\n[\s\S]*?\n---\n/.exec(text)?.[0] ?? '';
      return text !== renderLauncher({ frontmatter, skill: skillOf(text) });
    });
    expect(
      differ.map(
        (f) => `${path.basename(f)} does not match the generated launcher`
      )
    ).toEqual([]);
    for (const name of ['dev-team-local', 'reflexion-loop-local'])
      expect(skillOf(read(`.agents/workflows/${name}.md`))).toBe(name);
  });

  // A person typed the command; without actorType USER the server holds a
  // deploy- or scale-phase skill until the user approves it.
  it('every deploy- or scale-phase launcher passes actorType "USER"', () => {
    const { entries } = JSON.parse(read('.ai/agent-surfaces.json'));
    const folder = (key: string) =>
      ({ pm: 'pm-skills', hr: 'hr-skills' })[key] ?? 'skills';
    const phaseOf = (e: { domainKey: string; fetchName: string }) =>
      matter(read(`.ai/${folder(e.domainKey)}/${e.fetchName}.md`)).data.phase;
    const gated = entries.filter(
      (e: {
        workflowPath: string | null;
        domainKey: string;
        fetchName: string;
      }) => e.workflowPath && ['deploy', 'scale'].includes(phaseOf(e))
    );
    expect(gated.length).toBeGreaterThanOrEqual(10);
    for (const { workflowPath } of gated)
      expect(read(workflowPath)).toContain('actorType: "USER"');
  });

  // As the web app's chat reads it (apps/dashboard/src/app/api/chat/utils.ts).
  it('the live chat reads the stub, which names the skill and the fallback', async () => {
    const service = new FileSystemService(repoRoot, null);
    const text = (await service.readSkill('code-review', 'workflow'))?.content;
    expect(text).toContain('Load the skill `code-review-checklist` with the');
    expect(text).toContain('own skill tool has another name, use that');
  });

  // Cursor and Continue copy launchers as they are, so a note for people in
  // a launcher would reach the agent.
  it('no launcher holds an HTML comment', () => {
    expect(launchers.filter((file) => read(file).includes('<!--'))).toEqual([]);
  });

  // A stub has no numbered phases, so no skill may point at one.
  it('no skill names a numbered phase of its command', () => {
    const skills = ['skills', 'pm-skills', 'hr-skills'].flatMap((dir) =>
      fs
        .readdirSync(path.join(repoRoot, '.ai', dir))
        .filter((file) => file.endsWith('.md'))
        .map((file) => `.ai/${dir}/${file}`)
    );
    const stale = skills.filter((file) =>
      /Phase \d+ of the\s+command/.test(read(file))
    );
    expect(stale).toEqual([]);
  });
});
