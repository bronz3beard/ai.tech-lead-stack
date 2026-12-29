/**
 * Files `tech-lead-stack init` copies onto the machine (slash commands, Cursor
 * skills, Continue prompts, project workflows), and the record of them in
 * ~/.tech-lead-stack/installed.json.
 *
 * npx runs the package from a cache folder npm may clear at any time, so these
 * are copies rather than links into it. The record holds each file's hash so
 * that a later `init` refreshes only files it wrote and nobody changed, and
 * `uninstall` removes only those. A symlink (a clone install's link) or a file
 * someone edited is always left alone.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MANIFEST_FILE = path.join(
  os.homedir(),
  '.tech-lead-stack',
  'installed.json'
);

/**
 * The note the refresh leaves beside the record when it moves an install to
 * the Developer pack. lib/install-record.ts reads it and shows it once.
 */
export const upgradeNoteFile = (recordFile = MANIFEST_FILE) =>
  path.join(path.dirname(recordFile), 'upgrade-note.json');

/** The install groups, as skill frontmatter names them (`pack:`). */
export const PACKS = ['developer', 'design', 'pm', 'hr'];

/**
 * The packs a record installed, in PACKS order. Developer is always one of
 * them; a record from before packs existed, and any name this version does
 * not know, count for nothing more.
 */
export const packsOf = (record) =>
  PACKS.filter((p) => p === 'developer' || namedPacks(record).includes(p));

function namedPacks(record) {
  return Array.isArray(record?.packs) ? record.packs : [];
}

/**
 * The `packs` to save in a record: Developer, the names it already has, and
 * `added`. A name this version does not know is kept as it is (a later
 * version may have written it); only rendering filters, through `packsOf`.
 */
export const packsToSave = (record, added = []) => [
  ...new Set(['developer', ...namedPacks(record), ...added]),
];

export const hashOf = (content) =>
  crypto.createHash('sha256').update(content).digest('hex');

/**
 * The record with every key present. `source` and `surfaces` stay null for a
 * record written before they existed (init <= 2.1.0): the refresh tells that
 * legacy shape apart from "nothing selected" (an empty array). `packs` is null
 * for a record written before packs existed; read it through `packsOf`. It
 * is kept as found: a value that is not a list means a damaged record, which
 * the refresh leaves alone. `pendingNote` is the upgrade note the refresh
 * still has to write to its file (refresh.mjs). `choices` is what the user
 * told `init` to keep (cli/init-choices.ts); every writer passes it on.
 */
export function parseManifest(text) {
  try {
    const parsed = JSON.parse(text);
    return {
      version: parsed.version ?? null,
      files: parsed.files ?? {},
      source: parsed.source ?? null,
      surfaces: Array.isArray(parsed.surfaces) ? parsed.surfaces : null,
      lastRefresh: parsed.lastRefresh ?? null,
      packs: parsed.packs ?? null,
      pendingNote: parsed.pendingNote ?? null,
      choices: parsed.choices ?? null,
    };
  } catch {
    return {
      version: null,
      files: {},
      source: null,
      surfaces: null,
      lastRefresh: null,
      packs: null,
      pendingNote: null,
      choices: null,
    };
  }
}

const serialize = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`;
const tempFor = (file) => `${file}.${process.pid}.tmp`;

export function readManifest(file = MANIFEST_FILE) {
  try {
    return parseManifest(fs.readFileSync(file, 'utf8'));
  } catch {
    return parseManifest('{}');
  }
}

/** Written to a temp file and renamed, so a reader never sees half a record. */
export function writeManifest(manifest, file = MANIFEST_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tempFor(file), serialize(manifest));
  fs.renameSync(tempFor(file), file);
}

/**
 * Where install outputs are rendered from: a clone (its root has `.git`; the
 * path is canonical so a symlinked checkout still matches) or the npm package
 * (any npx cache folder; it changes between versions).
 */
export async function sourceOf(root) {
  try {
    await fs.promises.access(path.join(root, '.git'));
    return { kind: 'clone', root: await fs.promises.realpath(root) };
  } catch {
    return { kind: 'npm' };
  }
}

/** Async twins for the refresh, which must not block the MCP server. */
export async function loadManifest(file = MANIFEST_FILE) {
  try {
    return parseManifest(await fs.promises.readFile(file, 'utf8'));
  } catch {
    return parseManifest('{}');
  }
}

export async function saveManifest(manifest, file = MANIFEST_FILE) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.promises.writeFile(tempFor(file), serialize(manifest));
  await fs.promises.rename(tempFor(file), file);
}

/**
 * The folders of a project file that must be real folders: from the
 * project's `.agents` or `.ai` down to the file's own folder. When one of
 * them is a link, the path reaches someone else's file (a clone's launcher,
 * say), which is never ours to change or remove. A file outside a project
 * (under ~/.claude, ~/.cursor, ~/.continue) has none: a link above it is the
 * user's own layout.
 */
function projectFoldersOf(file) {
  const parts = file.split(path.sep);
  const top = Math.max(parts.lastIndexOf('.agents'), parts.lastIndexOf('.ai'));
  if (top < 0) return [];
  const folders = [];
  for (let end = top + 1; end < parts.length; end += 1)
    folders.push(parts.slice(0, end).join(path.sep));
  return folders;
}

const isLink = (stat) => Boolean(stat?.isSymbolicLink());

/** True when `file` is reached through a linked project folder. */
export const throughLinkSync = (file) =>
  projectFoldersOf(file).some((dir) =>
    isLink(fs.lstatSync(dir, { throwIfNoEntry: false }))
  );

/** The async twin, for the refresh. */
export async function throughLink(file) {
  for (const dir of projectFoldersOf(file))
    if (isLink(await fs.promises.lstat(dir).catch(() => null))) return true;
  return false;
}

const within = (file, root) => {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * True when `file` is, by its real path, a file of the toolbox at `root`.
 * `init` run inside a clone once recorded the clone's own launchers as
 * copies; they are the source, never ours to remove.
 */
export function inToolboxSync(file, root) {
  try {
    return within(fs.realpathSync(file), fs.realpathSync(root));
  } catch {
    return false;
  }
}

/** The async twin, for the refresh. */
export async function inToolbox(file, root) {
  try {
    const real = fs.promises.realpath;
    return within(await real(file), await real(root));
  } catch {
    return false;
  }
}

/**
 * Who a destination file belongs to:
 *   'free'   — nothing there yet;
 *   'ours'   — written by init and unchanged since;
 *   'theirs' — a symlink, a file init did not write or someone edited, or
 *              anything reached through a linked project folder.
 */
export function ownership(file, manifest) {
  if (throughLinkSync(file)) return 'theirs';
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return 'free';
  }
  if (stat.isSymbolicLink() || !stat.isFile()) return 'theirs';
  return manifest.files[file] === hashOf(fs.readFileSync(file))
    ? 'ours'
    : 'theirs';
}

/**
 * Copies `from` to `to` unless `to` is someone else's. A file that already
 * holds exactly the new content is adopted into the record. Returns
 * 'written', 'same' or 'kept'.
 */
export function copyOwned({ from, to, manifest }) {
  return writeOwned({ to, content: fs.readFileSync(from), manifest });
}

/**
 * copyOwned for generated content. `mode` (e.g. 0o755) is set whenever the
 * file ends up ours, including when it was already current.
 */
export function writeOwned({ to, content, manifest, mode }) {
  const owner = ownership(to, manifest);
  const setMode = () => mode !== undefined && fs.chmodSync(to, mode);
  if (owner === 'theirs') {
    const identical =
      fs.lstatSync(to).isFile() &&
      hashOf(fs.readFileSync(to)) === hashOf(content);
    if (!identical) return 'kept';
    setMode();
    manifest.files[to] = hashOf(content);
    return 'same';
  }
  if (owner === 'ours' && manifest.files[to] === hashOf(content)) {
    setMode();
    return 'same';
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, content);
  setMode();
  manifest.files[to] = hashOf(content);
  return 'written';
}

/** Records files that were written by other means (the command generator). */
export function recordFiles(manifest, files) {
  for (const file of files)
    manifest.files[file] = hashOf(fs.readFileSync(file));
}

/** Removes empty folders left behind, up to two levels, never the home folder. */
function pruneEmptyParents(file) {
  let dir = path.dirname(file);
  for (let level = 0; level < 2 && dir !== os.homedir(); level += 1) {
    try {
      if (fs.readdirSync(dir).length > 0) return;
      fs.rmdirSync(dir);
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

/**
 * Removes every recorded file that is still exactly as init wrote it.
 * Previews when `apply` is false. Returns what was (or would be) removed and
 * what was kept: a file that changed, or a file of the toolbox at `root`.
 */
export function removeOwned({ manifest, apply, root }) {
  const removed = [];
  const kept = [];
  for (const file of Object.keys(manifest.files)) {
    if (root && inToolboxSync(file, root)) {
      kept.push(file);
      continue;
    }
    const owner = ownership(file, manifest);
    if (owner === 'free') continue;
    if (owner === 'theirs') {
      kept.push(file);
      continue;
    }
    removed.push(file);
    if (apply) {
      fs.rmSync(file);
      pruneEmptyParents(file);
    }
  }
  return { removed, kept };
}
