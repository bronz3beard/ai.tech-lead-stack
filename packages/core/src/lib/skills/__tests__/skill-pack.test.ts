import { PACK_NOTICE, decodePack, encodePack } from '../skill-pack';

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
});
