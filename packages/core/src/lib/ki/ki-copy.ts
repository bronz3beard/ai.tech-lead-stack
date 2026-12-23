import { randomBytes } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { isKiSlug, resolveKiHome } from './ki-service';

/** Folders Antigravity's app, IDE and CLI keep knowledge items in. */
export const oldKiRoots = (): string[] =>
  ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((surface) =>
    path.join(os.homedir(), '.gemini', surface, 'knowledge')
  );

export interface KiCopyResult {
  copied: number;
  /** Copied items with no `projectName` or `updatedAt` (copied as they are). */
  incomplete: number;
  /** Links and other entries that are not plain files or folders, left behind. */
  skipped: number;
  /** Slugs in an old folder and the store with different contents; both kept. */
  differ: string[];
}

const missing = (error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') return undefined;
  throw error;
};

/** An item's `updatedAt` as a time, or NaN when it cannot be read. */
const updatedAt = (dir: string): Promise<number> =>
  fs
    .readFile(path.join(dir, 'metadata.json'), 'utf-8')
    .then((raw) => Date.parse(JSON.parse(raw).updatedAt))
    .catch(() => NaN);

/** True when both folders hold the same names and the same file bytes. */
async function sameTree(a: string, b: string): Promise<boolean> {
  const names = async (dir: string) =>
    (await fs.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() || e.isDirectory()) // as the copy does
      .map((e) => `${e.isDirectory() ? 'd' : 'f'}:${e.name}`)
      .sort();
  const [left, right] = await Promise.all([names(a), names(b)]);
  if (left.join('\n') !== right.join('\n')) return false;
  for (const entry of left) {
    const [inA, inB] = [a, b].map((dir) => path.join(dir, entry.slice(2)));
    const same = entry.startsWith('d:')
      ? await sameTree(inA, inB)
      : (await fs.readFile(inA)).equals(await fs.readFile(inB));
    if (!same) return false;
  }
  return true;
}

/**
 * @desc Copies item folders from Antigravity's old folders into the store
 * (at server start and in `doctor`). The old folders are never changed and no
 * item is overwritten: each copy goes to a temp folder in the store and is
 * renamed into place; a rename onto an existing slug fails and is skipped, so
 * two servers starting at once never overwrite each other.
 */
export async function copyOldKnowledgeItems({
  roots = oldKiRoots(),
  store = resolveKiHome(),
}: { roots?: string[]; store?: string } = {}): Promise<KiCopyResult> {
  const result: KiCopyResult = {
    copied: 0,
    incomplete: 0,
    skipped: 0,
    differ: [],
  };
  const storeReal = await fs.realpath(store).catch(missing);
  for (const root of roots) {
    const rootReal = await fs.realpath(root).catch(missing);
    if (!rootReal || rootReal === storeReal) continue; // missing, or the adapter's link
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      // Plain files (knowledge.lock), links and non-slug names stay behind.
      if (!entry.isDirectory() || !isKiSlug(entry.name)) continue;
      const from = path.join(root, entry.name);
      const to = path.join(store, entry.name);
      if (await fs.stat(to).catch(missing)) {
        // The store's copy is as new or newer (updated since the copy):
        // nothing to tell. Otherwise name it when the contents differ.
        const [oldAt, storeAt] = await Promise.all([from, to].map(updatedAt));
        if (!(storeAt >= oldAt) && !(await sameTree(from, to)))
          result.differ.push(entry.name);
        continue;
      }
      const temp = path.join(store, `.copy-${randomBytes(6).toString('hex')}`);
      await fs.mkdir(store, { recursive: true });
      // Only plain files and folders: a link could point at any file.
      await fs.cp(from, temp, {
        recursive: true,
        filter: async (source) => {
          const entry = await fs.lstat(source);
          if (entry.isFile() || entry.isDirectory()) return true;
          result.skipped += 1;
          return false;
        },
      });
      const placed = await fs.rename(temp, to).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          // The slug appeared meanwhile (EPERM is how Windows says so).
          if (['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(error.code ?? ''))
            return false;
          throw error;
        }
      );
      if (!placed) {
        await fs.rm(temp, { recursive: true, force: true }); // another copy won
        continue;
      }
      result.copied += 1;
      const meta = await fs
        .readFile(path.join(to, 'metadata.json'), 'utf-8')
        .then((raw): unknown => JSON.parse(raw))
        .catch(() => undefined);
      const fields = (meta ?? {}) as Record<string, unknown>;
      if (!fields.projectName || !fields.updatedAt) result.incomplete += 1;
    }
  }
  result.differ = [...new Set(result.differ)].sort();
  if (result.copied || result.differ.length) {
    const differ = result.differ.length ? `: ${result.differ.join(', ')}` : '';
    const skipped = result.skipped
      ? `; ${result.skipped} links or special files left behind`
      : '';
    console.error(
      `[tls] knowledge items: copied ${result.copied} from Antigravity's folders into ${store} (${result.incomplete} without projectName or updatedAt)${skipped}; ${result.differ.length} in both places with different contents${differ}`
    );
  }
  return result;
}
