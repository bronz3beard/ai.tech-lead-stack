import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { KiService, resolveKiHome } from 'knowledge-items';

describe('the knowledge-item store (KI_HOME)', () => {
  let fakeHome: string;
  let homeSpy: jest.SpyInstance;
  const savedKiHome = process.env.KI_HOME;

  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-store-'));
    homeSpy = jest.spyOn(os, 'homedir').mockReturnValue(fakeHome);
    delete process.env.KI_HOME;
  });

  afterEach(() => {
    homeSpy.mockRestore();
    if (savedKiHome === undefined) delete process.env.KI_HOME;
    else process.env.KI_HOME = savedKiHome;
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('defaults to ~/.knowledge-items, and KI_HOME overrides it', () => {
    expect(resolveKiHome()).toBe(path.join(fakeHome, '.knowledge-items'));
    process.env.KI_HOME = path.join(fakeHome, 'elsewhere');
    expect(resolveKiHome()).toBe(path.join(fakeHome, 'elsewhere'));
  });

  it('refuses a relative KI_HOME with a plain message', () => {
    process.env.KI_HOME = 'relative/store';
    expect(() => resolveKiHome()).toThrow('KI_HOME must be an absolute path');
  });

  it('an update keeps fields it was not asked to change', async () => {
    const store = new KiService({ home: resolveKiHome() });
    await store.upsertKnowledgeItem({
      slug: 'auth-notes',
      summary: 'First',
      projectName: 'demo',
      artifacts: [{ name: 'notes.md', content: 'one' }],
    });
    const metaPath = path.join(resolveKiHome(), 'auth-notes', 'metadata.json');
    const decision = { choice: 'keep', by: 'owner' };
    const onDisk = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    fs.writeFileSync(metaPath, JSON.stringify({ ...onDisk, decision }));

    await store.upsertKnowledgeItem({
      slug: 'auth-notes',
      summary: 'Second',
      artifacts: [{ name: 'notes.md', content: 'two' }],
    });

    const after = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    if (!('decision' in after)) {
      throw new Error('metadata lost "decision" after upsert');
    }
    expect(after.decision).toEqual(decision);
    expect(after.projectName).toBe('demo');
    expect(after.summary).toBe('Second');
  });

  it.each(['../x', 'Bad_Slug', '', 'a/b'])(
    'refuses the slug %j with a plain message',
    async (slug) => {
      const store = new KiService({ home: resolveKiHome() });
      const message = /Not a valid slug/;
      await expect(
        store.upsertKnowledgeItem({ slug, summary: 's', artifacts: [] })
      ).rejects.toThrow(message);
      await expect(store.readKnowledgeItem(slug)).rejects.toThrow(message);
      await expect(store.setApproval(slug, 'draft')).rejects.toThrow(message);
      expect(fs.existsSync(path.join(fakeHome, 'x'))).toBe(false);
    }
  );

  it('refuses an artifact name with a folder part', async () => {
    const store = new KiService({ home: resolveKiHome() });
    await expect(
      store.upsertKnowledgeItem({
        slug: 'ok-slug',
        summary: 's',
        artifacts: [{ name: '../../escape.md', content: 'x' }],
      })
    ).rejects.toThrow('Not a valid artifact name');
    expect(fs.existsSync(path.join(resolveKiHome(), 'escape.md'))).toBe(false);
  });

  it('never replaces a metadata.json it cannot read as an object', async () => {
    const dir = path.join(resolveKiHome(), 'broken-item');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'metadata.json'), '{ not json');
    const store = new KiService({ home: resolveKiHome() });
    await expect(
      store.upsertKnowledgeItem({
        slug: 'broken-item',
        summary: 's',
        artifacts: [],
      })
    ).rejects.toThrow('metadata.json of "broken-item" is not valid JSON');
    expect(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf-8')).toBe(
      '{ not json'
    );
  });

  it('an approval never replaces a metadata.json that is not an object', async () => {
    const store = new KiService({ home: resolveKiHome() });
    for (const raw of ['[1]', 'null']) {
      const dir = path.join(resolveKiHome(), 'odd-item');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'metadata.json'), raw);
      await expect(
        store.setApproval('odd-item', 'human-approved', 'owner')
      ).rejects.toThrow(
        'metadata.json of "odd-item" does not hold a JSON object'
      );
      expect(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf-8')).toBe(
        raw
      );
    }
  });

  it('a write that fails halfway leaves the old metadata.json whole', async () => {
    const store = new KiService({ home: resolveKiHome() });
    await store.upsertKnowledgeItem({
      slug: 'safe-item',
      summary: 'First',
      artifacts: [],
    });
    const dir = path.join(resolveKiHome(), 'safe-item');
    const before = fs.readFileSync(path.join(dir, 'metadata.json'), 'utf-8');
    const realWrite = fsp.writeFile;
    // A disk that fills up halfway through each write.
    const halfWrite = async (file: string, data: string) => {
      await realWrite(file, data.slice(0, 10));
      throw Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    };
    const spy = jest
      .spyOn(fsp, 'writeFile')
      .mockImplementation(halfWrite as unknown as typeof fsp.writeFile);
    try {
      await expect(
        store.upsertKnowledgeItem({
          slug: 'safe-item',
          summary: 'Second',
          artifacts: [],
        })
      ).rejects.toThrow('the disk is full');
      await expect(
        store.setApproval('safe-item', 'human-approved', 'owner')
      ).rejects.toThrow('the disk is full');
    } finally {
      spy.mockRestore();
    }
    expect(fs.readFileSync(path.join(dir, 'metadata.json'), 'utf-8')).toBe(
      before
    );
    expect(fs.readdirSync(dir).sort()).toEqual(['artifacts', 'metadata.json']);
  });

  it('never reads or writes through a linked artifact (a read leaves it out)', async () => {
    const store = new KiService({ home: resolveKiHome() });
    await store.upsertKnowledgeItem({
      slug: 'linked',
      summary: 's',
      artifacts: [{ name: 'a.md', content: 'one' }],
    });
    const secret = path.join(fakeHome, 'secret.txt');
    fs.writeFileSync(secret, 'private');
    fs.symlinkSync(
      secret,
      path.join(resolveKiHome(), 'linked', 'artifacts', 'b.md')
    );
    const read = await store.readKnowledgeItem('linked');
    expect(read?.artifacts.map((a) => a.name)).toEqual(['a.md']);
    await expect(
      store.upsertKnowledgeItem({
        slug: 'linked',
        summary: 's',
        artifacts: [{ name: 'b.md', content: 'overwritten' }],
      })
    ).rejects.toThrow('artifacts/b.md in "linked" is not a regular file');
    expect(fs.readFileSync(secret, 'utf-8')).toBe('private');
  });

  it('a missing item reads as null, a damaged one is marked, never a stderr line', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const store = new KiService({ home: resolveKiHome() });
      await expect(store.readKnowledgeItem('plan')).resolves.toBeNull();
      fs.mkdirSync(path.join(resolveKiHome(), 'no-metadata'), {
        recursive: true,
      });
      await expect(store.readKnowledgeItem('no-metadata')).rejects.toThrow(
        'Knowledge item "no-metadata" has no metadata.json'
      );
      await store.upsertKnowledgeItem({
        slug: 'hand-edited',
        summary: 's',
        artifacts: [{ name: 'a.md', content: 'one' }],
      });
      const file = path.join(resolveKiHome(), 'hand-edited/artifacts/a.md');
      fs.writeFileSync(file, 'changed by hand');
      const damaged = await store.readKnowledgeItem('hand-edited');
      expect(damaged?.integrity).toBe('mismatch');
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
    }
  });

  it('works with no store folder: a list is empty and creates nothing', async () => {
    const store = new KiService({ home: resolveKiHome() });
    await expect(store.listKnowledgeItems()).resolves.toEqual([]);
    expect(fs.existsSync(resolveKiHome())).toBe(false);
  });
});
