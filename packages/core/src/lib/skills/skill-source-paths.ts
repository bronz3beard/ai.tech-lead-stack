/**
 * Which files are sources of the toolbox's skills, so `read_region` does not
 * hand one out in place of `get_skills`. The same path rules live in
 * packages/core/hooks/read-guard.mjs (a single plain file that is copied on
 * its own, so it cannot import this one); one fixture file,
 * `__tests__/fixtures/skill-source-paths.json`, tests both.
 */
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
  if (path.basename(posix) === 'skills.pack') return 'the skill pack';
  if (OLD_NPM_COPY.test(posix)) return 'an older npm copy of the toolbox';
  if (!install) return null;
  const rel = path.relative(install, file).split(path.sep).join('/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const inSkills = SKILL_FOLDERS.some(
    (folder) => rel === `.ai/${folder}` || rel.startsWith(`.ai/${folder}/`)
  );
  return inSkills ? 'a skill source in the toolbox install' : null;
}
