import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {
  PACK_NOTICE,
  decodePack,
  encodePack,
  loadSkills,
  packPath,
} from '../skill-pack';

async function tree(files: Record<string, string>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tls-pack-'));
  for (const [rel, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  }
  return root;
}

describe('skill pack', () => {
  const skills = [
    { name: 'ask', folder: 'skills', sha256: 'a1', text: '# Ask\n' },
    { name: 'pm-story', folder: 'pm-skills', sha256: 'b2', text: '# Story\n' },
  ];

  it('round-trips skills under a plain first line and a hash line', async () => {
    const pack = await encodePack(skills);
    const [notice, hash, body] = pack.split('\n');
    expect(notice).toBe(PACK_NOTICE);
    expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(body).not.toContain('Ask');
    expect(await decodePack(pack)).toEqual(skills);
  });

  it('refuses a pack that was changed', async () => {
    const [notice, hash] = (await encodePack(skills)).split('\n');
    const otherBody = (await encodePack([])).split('\n')[2];
    await expect(
      decodePack([notice, hash, otherBody].join('\n'))
    ).rejects.toThrow(/skills\.pack does not match its hash/);
    await expect(decodePack('not a pack')).rejects.toThrow(/skills\.pack/);
  });

  it('builds the list from a clone and serves an edit without a restart', async () => {
    const root = await tree({
      '.ai/skills/ask.md': 'Ask.\n',
      '.ai/pm-skills/pm-story.md': 'Story.\n',
      '.ai/skills/notes.txt': 'not a skill',
    });
    const names = (await loadSkills(root)).map((s) => `${s.folder}/${s.name}`);
    expect(names).toEqual(['skills/ask', 'pm-skills/pm-story']);
    const ask = path.join(root, '.ai/skills/ask.md');
    await fs.writeFile(ask, 'Edited.\n');
    await fs.utimes(ask, new Date(), new Date(Date.now() + 5000));
    expect((await loadSkills(root))[0].text).toBe('Edited.\n');
    await expect(fs.access(packPath(root))).rejects.toThrow(); // never written
  });

  it('serves the pack where there is one', async () => {
    const root = await tree({ '.ai/skills.pack': await encodePack(skills) });
    expect(await loadSkills(root)).toEqual(skills);
  });
});
