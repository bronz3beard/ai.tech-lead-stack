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

/** A temp folder older than this was left by a run that stopped. */
const STALE_TEMP_MS = 10 * 60 * 1000;

/** Removes `.copy-*` folders an earlier run left; a fresh one may be in use. */
async function removeStaleTemps(store: string): Promise<void> {
  const names = (await fs.readdir(store).catch(missing)) ?? [];
  for (const name of names.filter((n) => n.startsWith('.copy-'))) {
    const temp = path.join(store, name);
    const entry = await fs.lstat(temp).catch(missing);
    if (entry && Date.now() - entry.mtimeMs > STALE_TEMP_MS)
      await fs.rm(temp, { recursive: true, force: true });
  }
}

/** Copies one item folder in through a temp folder; the temp never stays. */
async function copyItem(o: {
  from: string;
  to: string;
  store: string;
  result: KiCopyResult;
}): Promise<void> {
  const { from, to, store, result } = o;
  if (await fs.stat(to).catch(missing)) {
    // The store's copy is as new or newer (updated since the copy):
    // nothing to tell. Otherwise name it when the contents differ.
    const [oldAt, storeAt] = await Promise.all([from, to].map(updatedAt));
    if (!(storeAt >= oldAt) && !(await sameTree(from, to)))
      result.differ.push(path.basename(to));
    return;
  }
  const temp = path.join(store, `.copy-${randomBytes(6).toString('hex')}`);
  await fs.mkdir(store, { recursive: true });
  try {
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
    await fs.rename(temp, to);
  } catch (error) {
    await fs.rm(temp, { recursive: true, force: true });
    // The slug appeared meanwhile (EPERM is how Windows says so).
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(code)) return; // another copy won
    throw error;
  }
  result.copied += 1;
  const meta = await fs
    .readFile(path.join(to, 'metadata.json'), 'utf-8')
    .then((raw): unknown => JSON.parse(raw))
    .catch(() => undefined);
  const fields = (meta ?? {}) as Record<string, unknown>;
  if (!fields.projectName || !fields.updatedAt) result.incomplete += 1;
}

/**
 * @desc Copies item folders from Antigravity's old folders into the store
 * (at server start and in `doctor`). The old folders are never changed and no
 * item is overwritten: each copy goes to a temp folder in the store and is
 * renamed into place; a rename onto an existing slug fails and is skipped, so
 * two servers starting at once never overwrite each other. An item that
 * cannot be copied is named on stderr and skipped; the rest still copy.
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
  await removeStaleTemps(store);
  for (const root of roots) {
    const rootReal = await fs.realpath(root).catch(missing);
    if (!rootReal || rootReal === storeReal) continue; // missing, or a link to the store
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      // Plain files (knowledge.lock), links and non-slug names stay behind.
      if (!entry.isDirectory() || !isKiSlug(entry.name)) continue;
      const from = path.join(root, entry.name);
      const to = path.join(store, entry.name);
      await copyItem({ from, to, store, result }).catch((error: Error) =>
        console.error(
          `[tls] knowledge items: could not copy ${entry.name} from ${root}, skipped: ${error.message}`
        )
      );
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
