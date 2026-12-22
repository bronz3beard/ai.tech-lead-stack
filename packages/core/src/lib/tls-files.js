/**
 * The one way the toolbox writes, reads and deletes a file it keeps in a
 * project, under `<root>/.tls/`. The project is the agent's repository, so anything in it can
 * be a link (a cloned repo can commit `.tls/x -> ~/.bashrc`). Nothing here
 * follows one: `.tls` and each folder below it must be a real folder, and a file is written as a new
 * temporary file renamed over its target, which replaces a link instead of
 * writing through it; a file is read only when it is a plain file. Git ignores `.tls/` through `.tls/.gitignore`, holding
 * `*`, made when missing; the project's own `.gitignore` is never touched.
 *
 * Plain JavaScript with JSDoc types, so the MCP server, its Jest tests and the
 * stack tool scripts (`scripts/*.mjs`) share it. Async only: the server calls it.
 */
import { randomBytes } from 'node:crypto';
import {
  constants,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

/** `dir` without following a link: `undefined` when it is missing; throws
 * when a link or a file is in its place. */
async function folderStat(dir) {
  const stat = await lstat(dir).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (stat && !stat.isDirectory())
    throw new Error(
      `${dir} is a link or a file, not a folder: remove or rename it, then try again`
    );
  return stat;
}

/** Makes `dir` when it is missing; refuses a link or a file in its place. */
async function realFolder(dir) {
  if (await folderStat(dir)) return;
  try {
    await mkdir(dir);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    await realFolder(dir); // made by another run at the same time
  }
}

/**
 * Makes `<root>/.tls` and its `.gitignore` when missing.
 * @param {string} root the project folder
 * @returns {Promise<string>} the `.tls` folder
 */
async function ensureTlsFolder(root) {
  const tls = path.join(root, '.tls');
  await realFolder(tls);
  try {
    // `wx` never follows a link: an existing name, link or not, is kept.
    await writeFile(path.join(tls, '.gitignore'), '*\n', { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return tls;
}

/**
 * Writes `<root>/.tls/<file>` without following a link. `file` may name
 * folders (`output/<skill>/<day>/report.md`): each must be a real folder, and
 * is made when missing.
 * @param {{ root: string, file: string, data: string | Uint8Array }} options
 * @returns {Promise<string>} the path written
 */
export async function writeTlsFile({ root, file, data }) {
  const parts = path.normalize(file).split(path.sep);
  if (path.isAbsolute(file) || parts.includes('..'))
    throw new Error(`${file} is not a path inside .tls`);
  let dir = await ensureTlsFolder(root);
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part);
    await realFolder(dir);
  }
  return replaceFile(path.join(dir, parts[parts.length - 1]), data);
}

/** Writes `target` as a new temporary file renamed over it, which replaces a
 * link at `target` instead of writing through it. */
async function replaceFile(target, data) {
  const temp = path.join(
    path.dirname(target),
    `.${randomBytes(6).toString('hex')}.tmp`
  );
  await writeFile(temp, data, { flag: 'wx' }).catch(async (error) => {
    // Only the file this call made: `wx` never opens one already there.
    if (error.code !== 'EEXIST') await rm(temp, { force: true });
    throw error;
  });
  try {
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    if (error.code === 'EISDIR')
      throw new Error(
        `${target} is a folder: remove or rename it, then try again`
      );
    throw error;
  }
  return target;
}

/**
 * Checks, writing nothing, that `dir` is inside `<root>/.tls` and that `.tls`
 * and each folder below it down to `dir` is a real folder or missing. Call it
 * before listing, reading or deleting there.
 * @param {{ root: string, dir: string }} options
 */
export async function assertTlsFolder({ root, dir }) {
  const tls = path.join(root, '.tls');
  const inside = path.relative(tls, dir);
  if (path.isAbsolute(inside) || inside.split(path.sep)[0] === '..')
    throw new Error(`${dir} is not a folder inside .tls`);
  let at = tls;
  for (const part of ['', ...inside.split(path.sep).filter(Boolean)]) {
    at = path.join(at, part);
    if (!(await folderStat(at))) return;
  }
}

const notAFile = (file) =>
  new Error(
    `${file} is not a plain file (a link or a folder, for example): remove or rename it, then try again`
  );

/**
 * Reads `<root>/.tls/<file>` as text, never through a link: each folder from
 * `.tls` down must be a real folder and the file a plain file. `undefined`
 * when it is missing.
 * @param {{ root: string, file: string }} options
 * @returns {Promise<string | undefined>}
 */
export async function readTlsFile({ root, file }) {
  const target = path.join(root, '.tls', file);
  await assertTlsFolder({ root, dir: path.dirname(target) });
  const stat = await lstat(target).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!stat) return undefined;
  if (!stat.isFile()) throw notAFile(target);
  // No-follow: a link swapped in after the check is refused, not followed.
  const flags =
    constants.O_RDONLY |
    (constants.O_NOFOLLOW ?? 0) |
    (constants.O_NONBLOCK ?? 0);
  const handle = await open(target, flags).catch((error) => {
    throw error.code === 'ELOOP' ? notAFile(target) : error;
  });
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== stat.ino) throw notAFile(target);
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

/**
 * Deletes `<root>/.tls/<file>` when it is there, never through a linked
 * folder; a link in the file's place is deleted, not what it points to.
 * @param {{ root: string, file: string }} options
 */
export async function removeTlsFile({ root, file }) {
  const target = path.join(root, '.tls', file);
  await assertTlsFolder({ root, dir: path.dirname(target) });
  await rm(target, { force: true });
}

const lstatOrNull = (at) => lstat(at).catch(() => null);
const realOrNull = (at) => realpath(at).catch(() => null);
const sameEntry = (a, b) => !!a && !!b && a.ino === b.ino && a.dev === b.dev;

/** `file` relative to `<root>/.tls`, or `undefined` when it is not inside it.
 * Decided on disk, not by spelling: walking up from `file`, a folder that is
 * the project's `.tls` entry itself (another case, or a path through a link to
 * the project, names the same entry), or the project folder followed by
 * `.tls`, puts `file` inside. */
async function inTlsFolder(root, file) {
  const tlsEntry = await lstatOrNull(path.join(root, '.tls'));
  const realRoot = await realOrNull(root);
  let at = path.resolve(file);
  while (path.dirname(at) !== at) {
    at = path.dirname(at);
    const rest = path.relative(at, path.resolve(file));
    if (sameEntry(await lstatOrNull(at), tlsEntry)) return rest;
    const [first, ...below] = rest.split(path.sep);
    if (first === '.tls' && below.length && realRoot === (await realOrNull(at)))
      return path.join(...below);
  }
  return undefined;
}

/**
 * Writes `<dir>/<name>` for a stack tool: through `writeTlsFile` when `dir` is
 * inside `<root>/.tls` (the default output folder), else into `dir` as given,
 * a folder the person named with `--out-dir`, made when missing. Either way a
 * link at the file is replaced, not written through.
 * @param {{ root: string, dir: string, name: string, data: string | Uint8Array }} options
 * @returns {Promise<string>} `<dir>/<name>`
 */
export async function writeOutputFile({ root, dir, name, data }) {
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes(path.sep)
  )
    throw new Error(
      `"${name}" is not a file name: it may not be empty, hold a / or be . or ..`
    );
  const file = path.join(dir, name);
  const inTls = await inTlsFolder(root, file);
  if (inTls !== undefined) {
    await writeTlsFile({ root, file: inTls, data });
    return file;
  }
  await mkdir(dir, { recursive: true }).catch((error) => {
    if (error.code === 'EEXIST')
      throw new Error(
        `${dir} is not a folder: remove or rename it, then try again`
      );
    if (error.code === 'ENOTDIR')
      throw new Error(
        `${dir} cannot be made: a name in its path is a file, not a folder; remove or rename it, then try again`
      );
    throw error;
  });
  return replaceFile(file, data);
}
