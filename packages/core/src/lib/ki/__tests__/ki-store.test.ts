import fs from 'fs';
import os from 'os';
import path from 'path';
import { KiService, resolveKiHome } from '../ki-service';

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

  it.each(['../x', 'Bad_Slug', '', 'a/b'])(
    'refuses the slug %j with a plain message',
    async (slug) => {
      const store = new KiService(resolveKiHome());
      const message = /Not a valid knowledge item slug/;
      await expect(
        store.upsertKnowledgeItem({ slug, summary: 's', artifacts: [] })
      ).rejects.toThrow(message);
      await expect(store.readKnowledgeItem(slug)).rejects.toThrow(message);
      await expect(store.setApproval(slug, 'draft')).rejects.toThrow(message);
      expect(fs.existsSync(path.join(fakeHome, 'x'))).toBe(false);
    }
  );
});
