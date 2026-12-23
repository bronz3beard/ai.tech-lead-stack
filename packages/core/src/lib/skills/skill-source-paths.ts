/**
 * Which files are sources of the toolbox's skills, so `read_region` does not
 * hand one out in place of `get_skills`. The same path rules live in
 * packages/core/hooks/read-guard.mjs (a single plain file that is copied on
 * its own, so it cannot import this one); one fixture file,
 * `__tests__/fixtures/skill-source-paths.json`, tests both.
 */
import fs from 'fs/promises';
import path from 'path';
import { SKILL_FOLDERS } from './skill-pack';

const OLD_NPM_COPY =
  /node_modules\/(@zenithfoundry\/)?tech-lead-stack\/\.ai(\/|$)/;
const WORKSPACE = 'tech-lead-stack-workspace';

/** Why `file` (absolute) is refused by its path alone, or null. */
export function refusedPath(
  file: string,
  install: string | null
): string | null {
  const posix = file.split(path.sep).join('/');
  if (path.basename(posix).toLowerCase() === 'skills.pack')
    return 'the skill pack';
  if (OLD_NPM_COPY.test(posix)) return 'an older npm copy of the toolbox';
  if (!install) return null;
  const rel = path.relative(install, file).split(path.sep).join('/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const inSkills = SKILL_FOLDERS.some(
    (folder) => rel === `.ai/${folder}` || rel.startsWith(`.ai/${folder}/`)
  );
  return inSkills ? 'a skill source in the toolbox install' : null;
}

// A toolbox repo has these beside its package.json. The name alone is not
// enough: one line in a project's package.json would switch the refusal off.
const REPO_FOLDERS = ['.ai/skills', '.agents/workflows'];
const holdsAll = async (dir: string, folders: string[]): Promise<boolean> => {
  const found = folders.map((f) =>
    fs.stat(path.join(dir, f)).then(
      () => true,
      () => false
    )
  );
  return (await Promise.all(found)).every(Boolean);
};

/** `dir` is inside a toolbox repo: a maintainer's checkout. */
async function inToolboxRepo(dir: string): Promise<boolean> {
  const name = await fs
    .readFile(path.join(dir, 'package.json'), 'utf8')
    .then((text) => JSON.parse(text).name as unknown)
    .catch(() => undefined);
  if (name === WORKSPACE && (await holdsAll(dir, REPO_FOLDERS))) return true;
  const parent = path.dirname(dir);
  return parent === dir ? false : inToolboxRepo(parent);
}

/** The first 600 bytes of `file` hold a guard line (a clone made anywhere). */
async function hasGuardHead(file: string): Promise<boolean> {
  const handle = await fs.open(file, 'r').catch(() => null);
  if (!handle) return false;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(600), 0, 600);
    return /^# tls-guard:/m.test(buffer.toString('utf8', 0, bytesRead));
  } finally {
    await handle.close();
  }
}

/**
 * Why a tool working in `project` must not read `file`, or null. Nothing is
 * refused when the project is a toolbox repo, so maintainers can read the
 * skills they edit. `install` is the folder the server runs from.
 */
export async function skillSourceRefusal(input: {
  file: string;
  project: string;
  install: string | null;
}): Promise<string | null> {
  if (await inToolboxRepo(input.project)) return null;
  const byPath = refusedPath(input.file, input.install);
  if (byPath) return byPath;
  return (await hasGuardHead(input.file))
    ? 'a file that starts with a tls-guard line'
    : null;
}
