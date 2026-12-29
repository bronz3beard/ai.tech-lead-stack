#!/usr/bin/env node
/**
 * Links the Continue prompts for install.sh: ~/.continue/prompts/<name>.prompt
 * to each launcher of the installed packs, so a `git pull` updates them. The
 * installed packs are Developer, the ones given here, and the ones the install
 * record names; a pack given here is added to that record, so a later run
 * without its flag keeps it. Links into this clone for any other pack are
 * removed (an older install linked the design ones for everyone). A prompt
 * file or link of the user's is never replaced.
 * Prints the number of prompts linked; what it kept or removed goes to stderr.
 *
 *   node scripts/install-continue-prompts.mjs <repo root> [--packs developer,pm]
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  loadManifest,
  ownership,
  PACKS,
  packsOf,
  packsToSave,
  saveManifest,
  sourceOf,
} from '../packages/core/src/install/copies.mjs';
import { waitForLock } from '../packages/core/src/install/lock.mjs';
import {
  packLaunchers,
  targetDir,
} from '../packages/core/src/install/surfaces.mjs';
import { linkState, linkTarget, within } from './toolbox-link.mjs';

const fail = (message) => {
  console.error(`install-continue-prompts: ${message}`);
  process.exit(1);
};

const [rootArg = '.', flag, list] = process.argv.slice(2);
if (flag !== undefined && flag !== '--packs') fail(`unknown option: ${flag}`);
const given = (list ?? 'developer').split(',').filter(Boolean);
const unknown = given.filter((p) => !PACKS.includes(p));
if (unknown.length > 0) fail(`unknown pack: ${unknown.join(', ')}`);

const root = path.resolve(rootArg);
const dir = targetDir('continue-prompts');

/** The record, with the packs given now added to it when it lacks one. */
async function recordWithPacks() {
  const missing = (record) => given.some((p) => !packsOf(record).includes(p));
  const before = await loadManifest();
  if (!missing(before)) return before;
  const lock = await waitForLock();
  try {
    const record = await loadManifest();
    const next = {
      ...record,
      source: record.source ?? (await sourceOf(root)),
      packs: packsToSave(record, given),
    };
    if (!(await lock.verify())) throw new Error('lost the install lock');
    await saveManifest(next);
    return next;
  } finally {
    await lock.release();
  }
}

/** What is at a prompt's path: 'free', 'ours' (safe to replace) or 'theirs'. */
async function ownerOf(file, record) {
  const stat = await fs.lstat(file).catch(() => null);
  if (!stat) return 'free';
  if (!stat.isSymbolicLink()) return ownership(file, record);
  // This name pointing nowhere is an install's, from a clone that moved.
  return linkState({ link: file, project: dir }) === 'theirs'
    ? 'theirs'
    : 'ours';
}

const record = await recordWithPacks().catch((e) => fail(e.message));
const wanted = new Map(
  (await packLaunchers({ root, packs: packsOf(record) })).map(
    ({ file, from }) => [file.replace(/\.md$/, '.prompt'), from]
  )
);

await fs.mkdir(dir, { recursive: true });
const realRoot = await fs.realpath(root);
let removed = 0;
for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
  const file = path.join(dir, entry.name);
  if (!entry.isSymbolicLink() || wanted.has(entry.name)) continue;
  if (!within(linkTarget(file), realRoot)) continue;
  await fs.rm(file);
  removed += 1;
}

const kept = [];
for (const [name, from] of wanted) {
  const file = path.join(dir, name);
  const owner = await ownerOf(file, record);
  if (owner === 'theirs') {
    kept.push(name);
    continue;
  }
  if (owner === 'ours') await fs.rm(file);
  await fs.symlink(from, file);
}

if (removed > 0)
  console.error(
    `   - Removed ${removed} prompt link(s) of packs you have not installed; add a pack with --design, --pm or --hr.`
  );
if (kept.length > 0)
  console.error(
    `   - Kept your own ${dir} file(s): ${kept.join(', ')}. To use the toolbox's, move yours away and run install.sh again.`
  );
console.log(wanted.size - kept.length);
