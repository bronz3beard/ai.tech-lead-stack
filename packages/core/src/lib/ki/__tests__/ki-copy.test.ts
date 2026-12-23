// tls's part of the copy: the three Antigravity folders and one stderr line.
// The copy itself (temp folders, links, two runs at once) is the
// knowledge-items package's, and its own tests cover it.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveKiHome } from 'knowledge-items';
import { copyOldKnowledgeItems } from '../ki-copy';

// Real folder copies: a busy machine can take seconds, so allow more than 5 s.
jest.setTimeout(30_000);

describe('old knowledge items reach the store (KI_HOME)', () => {
  let fakeHome: string;
  let homeSpy: jest.SpyInstance;
  const savedKiHome = process.env.KI_HOME;
  let errSpy: jest.SpyInstance;
  const old = (surface: string) =>
    path.join(fakeHome, '.gemini', surface, 'knowledge');
  const item = (o: { root: string; slug: string; updatedAt: string }) => {
    const dir = path.join(o.root, o.slug);
    fs.mkdirSync(path.join(dir, 'artifacts'), { recursive: true });
    const { slug: summary, updatedAt } = o;
    const meta = { summary, createdAt: updatedAt, updatedAt };
    fs.writeFileSync(path.join(dir, 'metadata.json'), JSON.stringify(meta));
    fs.writeFileSync(path.join(dir, 'artifacts', 'a.md'), o.root);
  };
  const [early, mid, late] = ['11-01', '12-01', '12-20'].map(
    (day) => `2026-${day}T00:00:00Z`
  );

  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-copy-'));
    homeSpy = jest.spyOn(os, 'homedir').mockReturnValue(fakeHome);
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.KI_HOME;
    item({ root: old('antigravity'), slug: 'app-item', updatedAt: mid });
    item({ root: old('antigravity-ide'), slug: 'ide-item', updatedAt: mid });
    item({ root: old('antigravity-cli'), slug: 'cli-item', updatedAt: mid });
    // Older in the store than in Antigravity's folder: a conflict.
    item({ root: old('antigravity'), slug: 'both-places', updatedAt: mid });
    item({ root: resolveKiHome(), slug: 'both-places', updatedAt: early });
    // Edited in the store after the copy: nothing to warn about.
    item({ root: old('antigravity'), slug: 'store-newer', updatedAt: mid });
    item({ root: resolveKiHome(), slug: 'store-newer', updatedAt: late });
  });

  afterEach(() => {
    homeSpy.mockRestore();
    if (savedKiHome !== undefined) process.env.KI_HOME = savedKiHome;
    errSpy.mockRestore();
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('copies from all three folders, with one [tls] line on stderr', async () => {
    const report = await copyOldKnowledgeItems();
    if (!fs.existsSync(path.join(resolveKiHome(), 'ide-item'))) {
      throw new Error('antigravity-ide item not copied to KI_HOME');
    }
    expect(report.copied.sort()).toEqual(['app-item', 'cli-item', 'ide-item']);
    expect(report.conflicts).toEqual(['both-places']);
    expect(report.storeNewer).toEqual(['store-newer']);
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(String(errSpy.mock.calls[0][0])).toMatch(
      /^\[tls\] knowledge-items: copied 3 /
    );
  });

  it('a later run is silent unless it copies or finds a conflict', async () => {
    await copyOldKnowledgeItems();
    fs.rmSync(path.join(resolveKiHome(), 'both-places'), { recursive: true });
    errSpy.mockClear();
    const again = await copyOldKnowledgeItems();
    expect(again.copied).toEqual(['both-places']);
    expect(errSpy).toHaveBeenCalledTimes(1);
    errSpy.mockClear();
    await copyOldKnowledgeItems();
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('does nothing, and makes no store, when there are no old folders', async () => {
    fs.rmSync(path.join(fakeHome, '.gemini'), { recursive: true });
    fs.rmSync(resolveKiHome(), { recursive: true });
    const report = await copyOldKnowledgeItems();
    expect(report.copied).toEqual([]);
    expect(fs.existsSync(resolveKiHome())).toBe(false);
    expect(errSpy).not.toHaveBeenCalled();
  });
});
