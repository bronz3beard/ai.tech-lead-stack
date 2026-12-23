import fs from 'fs';
import os from 'os';
import path from 'path';
import { copyOldKnowledgeItems } from '../ki-copy';
import { resolveKiHome } from '../ki-service';

/** Every file under `dir` with its text, so a test can see nothing changed. */
function treeOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of fs.readdirSync(dir, { recursive: true }) as string[]) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isFile()) out[name] = fs.readFileSync(file, 'utf-8');
  }
  return out;
}

// Real folder copies: a busy machine can take seconds, so allow more than 5 s.
jest.setTimeout(30_000);

describe('old knowledge items reach the store (KI_HOME)', () => {
  let fakeHome: string;
  let homeSpy: jest.SpyInstance;
  const savedKiHome = process.env.KI_HOME;
  let errSpy: jest.SpyInstance;
  const old = (surface: string) =>
    path.join(fakeHome, '.gemini', surface, 'knowledge');
  const item = (o: { root: string; slug: string; meta: object }) => {
    fs.mkdirSync(path.join(o.root, o.slug, 'artifacts'), { recursive: true });
    fs.writeFileSync(
      path.join(o.root, o.slug, 'metadata.json'),
      JSON.stringify(o.meta)
    );
    fs.writeFileSync(path.join(o.root, o.slug, 'artifacts', 'a.md'), o.slug);
  };
  const full = {
    summary: 's',
    projectName: 'p',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-copy-'));
    homeSpy = jest.spyOn(os, 'homedir').mockReturnValue(fakeHome);
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env.KI_HOME;
    item({ root: old('antigravity'), slug: 'app-item', meta: full });
    item({
      root: old('antigravity'),
      slug: 'no-project',
      meta: { summary: 's' },
    });
    item({ root: old('antigravity'), slug: 'both-places', meta: full });
    item({ root: old('antigravity'), slug: 'store-newer', meta: full });
    fs.writeFileSync(path.join(old('antigravity'), 'knowledge.lock'), 'lock');
    item({ root: old('antigravity-ide'), slug: 'ide-item', meta: full });
    fs.mkdirSync(old('antigravity-cli'), { recursive: true });
    fs.writeFileSync(path.join(old('antigravity-cli'), 'knowledge.lock'), '');
    // Older in the store than in Antigravity's folder: named, both kept.
    item({
      root: resolveKiHome(),
      slug: 'both-places',
      meta: { ...full, summary: 'old', updatedAt: '2026-11-01T00:00:00Z' },
    });
    // Updated in the store after the copy: nothing to tell.
    item({
      root: resolveKiHome(),
      slug: 'store-newer',
      meta: { ...full, summary: 'new', updatedAt: '2026-12-20T00:00:00Z' },
    });
  });

  afterEach(() => {
    homeSpy.mockRestore();
    if (savedKiHome !== undefined) process.env.KI_HOME = savedKiHome;
    errSpy.mockRestore();
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('copies every item folder, skips plain files, never overwrites', async () => {
    const sources = ['antigravity', 'antigravity-ide', 'antigravity-cli'].map(
      (s) => treeOf(old(s))
    );
    const result = await copyOldKnowledgeItems();
    const home = resolveKiHome();

    if (!fs.existsSync(path.join(home, 'ide-item', 'metadata.json'))) {
      throw new Error('antigravity-ide item not copied to KI_HOME');
    }
    expect(treeOf(path.join(home, 'app-item'))).toEqual(
      treeOf(path.join(old('antigravity'), 'app-item'))
    );
    expect(fs.existsSync(path.join(home, 'knowledge.lock'))).toBe(false);
    expect(
      JSON.parse(
        fs.readFileSync(path.join(home, 'no-project', 'metadata.json'), 'utf-8')
      )
    ).toEqual({ summary: 's' });
    expect(
      fs.readFileSync(path.join(home, 'both-places', 'metadata.json'), 'utf-8')
    ).toContain('"summary":"old"');
    expect(result).toEqual({
      copied: 3,
      incomplete: 1,
      skipped: 0,
      differ: ['both-places'],
    });
    expect(
      ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((s) =>
        treeOf(old(s))
      )
    ).toEqual(sources);
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(String(errSpy.mock.calls[0][0])).toMatch(/copied 3/);
  });

  it('two copies at once leave one complete item each, and no temp folder', async () => {
    await Promise.all([copyOldKnowledgeItems(), copyOldKnowledgeItems()]);
    const home = resolveKiHome();
    expect(fs.readdirSync(home).sort()).toEqual([
      'app-item',
      'both-places',
      'ide-item',
      'no-project',
      'store-newer',
    ]);
    expect(treeOf(path.join(home, 'ide-item'))).toEqual(
      treeOf(path.join(old('antigravity-ide'), 'ide-item'))
    );
  });

  it('a second run copies nothing and says nothing unless items differ', async () => {
    await copyOldKnowledgeItems();
    errSpy.mockClear();
    const again = await copyOldKnowledgeItems();
    expect(again).toEqual({
      copied: 0,
      incomplete: 0,
      skipped: 0,
      differ: ['both-places'],
    });
  });

  it('does nothing, and makes no store, when there are no old folders', async () => {
    fs.rmSync(path.join(fakeHome, '.gemini'), { recursive: true });
    fs.rmSync(resolveKiHome(), { recursive: true });
    const result = await copyOldKnowledgeItems();
    expect(result).toEqual({
      copied: 0,
      incomplete: 0,
      skipped: 0,
      differ: [],
    });
    expect(fs.existsSync(resolveKiHome())).toBe(false);
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('skips a root that is a link to the store', async () => {
    const root = old('antigravity');
    fs.rmSync(root, { recursive: true });
    fs.symlinkSync(resolveKiHome(), root);
    const result = await copyOldKnowledgeItems();
    expect(result.differ).toEqual([]);
  });

  it('leaves a link inside an item behind, and counts it', async () => {
    const secret = path.join(fakeHome, 'secret.txt');
    fs.writeFileSync(secret, 'private');
    const arts = path.join(old('antigravity'), 'app-item', 'artifacts');
    fs.symlinkSync(secret, path.join(arts, 'linked.md'));
    const result = await copyOldKnowledgeItems();
    const copied = path.join(resolveKiHome(), 'app-item', 'artifacts');
    const link = path.join(copied, 'linked.md');
    if (fs.lstatSync(link, { throwIfNoEntry: false }))
      throw new Error('a link inside an item was copied into the store');
    expect(fs.readFileSync(path.join(copied, 'a.md'), 'utf-8')).toBe(
      'app-item'
    );
    expect(result.skipped).toBe(1);
  });

  it('one unreadable item is skipped with a line; the rest are copied', async () => {
    const locked = path.join(
      old('antigravity'),
      'app-item',
      'artifacts',
      'a.md'
    );
    fs.chmodSync(locked, 0o000);
    try {
      const result = await copyOldKnowledgeItems();
      expect(result.copied).toBe(2); // no-project and ide-item
      const home = resolveKiHome();
      const temps = fs.readdirSync(home).filter((n) => n.startsWith('.copy-'));
      if (temps.length) throw new Error(`temp folder left: ${temps}`);
      expect(fs.existsSync(path.join(home, 'app-item'))).toBe(false);
      expect(
        errSpy.mock.calls.some((c) => /could not copy app-item/.test(c[0]))
      ).toBe(true);
    } finally {
      fs.chmodSync(locked, 0o644);
    }
  });

  it('removes a temp folder an earlier run left, but not a fresh one', async () => {
    const home = resolveKiHome();
    const stale = path.join(home, '.copy-stale');
    const fresh = path.join(home, '.copy-fresh');
    fs.mkdirSync(stale);
    fs.mkdirSync(fresh);
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    fs.utimesSync(stale, hourAgo, hourAgo);
    await copyOldKnowledgeItems();
    expect(fs.existsSync(stale)).toBe(false);
    expect(fs.existsSync(fresh)).toBe(true);
  });
});
