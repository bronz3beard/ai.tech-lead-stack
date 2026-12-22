/**
 * The one way the toolbox writes a file it keeps in a project, under
 * `<root>/.tls/`. The project is the agent's repository, so anything in it can
 * be a link (a cloned repo can commit `.tls/x -> ~/.bashrc`). Nothing here
 * follows one: `.tls` and each folder below it must be a real folder, and a file is written as a new
 * temporary file renamed over its target, which replaces a link instead of
 * writing through it. Git ignores `.tls/` through `.tls/.gitignore`, holding
 * `*`, made when missing; the project's own `.gitignore` is never touched.
 *
 * Plain JavaScript with JSDoc types, so the MCP server, its Jest tests and the
 * stack tool scripts (`scripts/*.mjs`) share it. Async only: the server calls it.
 */
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Makes `dir` when it is missing; refuses a link or a file in its place. */
async function realFolder(dir) {
  const stat = await lstat(dir).catch((error) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (stat?.isDirectory()) return;
  if (stat)
    throw new Error(
      `${dir} is a link or a file, not a folder: remove or rename it, then try again`
    );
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
export async function ensureTlsFolder(root) {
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
  const target = path.join(dir, parts[parts.length - 1]);
  const temp = path.join(dir, `.${randomBytes(6).toString('hex')}.tmp`);
  await writeFile(temp, data, { flag: 'wx' });
  try {
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  return target;
}

/**
 * Writes `<dir>/<name>` for a stack tool: through `writeTlsFile` when `dir` is
 * inside `<root>/.tls` (the default output folder), else into `dir` as given,
 * a folder the person named with `--out-dir`, made when missing.
 * @param {{ root: string, dir: string, name: string, data: string | Uint8Array }} options
 * @returns {Promise<string>} `<dir>/<name>`
 */
export async function writeOutputFile({ root, dir, name, data }) {
  const file = path.join(dir, name);
  const inTls = path.relative(path.resolve(root, '.tls'), path.resolve(file));
  if (inTls.split(path.sep)[0] !== '..' && !path.isAbsolute(inTls)) {
    await writeTlsFile({ root, file: inTls, data });
    return file;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(file, data);
  return file;
}
