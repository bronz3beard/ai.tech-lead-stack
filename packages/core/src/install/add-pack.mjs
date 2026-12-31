/**
 * Adds one pack to the install record, for the `add_pack` tool: a person asks
 * for it in chat, with no terminal. It writes the record only, never editor
 * files: the next start's refresh renders those for an install that `init` set
 * up, and leaves a record without surfaces alone.
 */
import fs from 'node:fs/promises';

import {
  MANIFEST_FILE,
  packsOf,
  packsToSave,
  parseManifest,
  saveManifest,
} from './copies.mjs';
import { LOCK_FILE, waitForLock } from './lock.mjs';

/** The editor is waiting for the answer, so give up well before it does. */
const WAIT_MS = 5_000;

async function readRecord(file) {
  const text = await fs.readFile(file, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '{}';
    throw error;
  });
  // parseManifest reads a damaged record as an empty one; saving that would
  // lose what it held.
  try {
    JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON; it was left as it was`);
  }
  return parseManifest(text);
}

/** True when the record changed, false when it already named the pack. */
export async function addPack(
  pack,
  { file = MANIFEST_FILE, lockFile = LOCK_FILE } = {}
) {
  const lock = await waitForLock({ file: lockFile, timeoutMs: WAIT_MS });
  try {
    const record = await readRecord(file);
    if (packsOf(record).includes(pack)) return false;
    await saveManifest({ ...record, packs: packsToSave(record, [pack]) }, file);
    return true;
  } finally {
    await lock.release();
  }
}
