#!/usr/bin/env node
/**
 * Tells what an install made from what is a user's own. install.sh and
 * cleanup.sh ask here before they replace or remove a link: a project's own
 * `AGENTS.md -> CLAUDE.md` has a name the toolbox uses too, so a name proves
 * nothing. Only where the link points does.
 *
 *   node scripts/toolbox-link.mjs targets <project>      the project targets
 *       (install/targets.mjs), one per line, for cleanup.sh: kind, path,
 *       source, label, state and link text, separated by \037
 *   node scripts/toolbox-link.mjs state <project> <link> prints the state
 *   node scripts/toolbox-link.mjs is-toolbox <folder>    exits 0 when it is
 *   node scripts/toolbox-link.mjs servers <file> <clone> the names of the
 *       servers in an editor's JSON config that start this clone, whose folder
 *       the caller knows as <clone>; nothing for a file that cannot be read
 *
 * The state of a link:
 *   ours     - it points into a toolbox: this clone (also at a file that is no
 *              longer there) or another clone found on disk;
 *   dangling - it points nowhere, and no toolbox is found there. It may be an
 *              install's, from a clone that was moved or deleted, or the
 *              user's: nothing on disk proves either;
 *   theirs   - it points anywhere else.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { projectTargets } from '../packages/core/src/install/targets.mjs';
import { isMain } from './lib/is-main.mjs';

const thisClone = fs.realpathSync(
  fileURLToPath(new URL('..', import.meta.url))
);

export const within = (file, root) =>
  file === root || file.startsWith(root + path.sep);

/**
 * True when a server's settings name one of the folders `roots`, and not only
 * a folder beside it whose name starts the same (<clone>-2).
 */
export function namesFolder(value, roots) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return roots.some((root) =>
    text
      .split(root)
      .slice(1)
      .some((rest) => rest === '' || /^["'\\/]/.test(rest))
  );
}

function serversNaming(file, roots) {
  try {
    const { mcpServers } = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Object.keys(mcpServers ?? {}).filter((name) =>
      namesFolder(mcpServers[name], roots)
    );
  } catch {
    return [];
  }
}

/** `file` with links in its folders followed; its own last part is not. */
function placeOf(file) {
  const dir = path.dirname(file);
  if (dir === file) return file;
  let real;
  try {
    real = fs.realpathSync.native(dir);
  } catch {
    real = placeOf(dir); // a folder that is not there
  }
  return path.join(real, path.basename(file));
}

/**
 * Where a link points, by its real folder. Links behind it are not followed:
 * a link to the user's own file is the user's, wherever that file leads.
 */
export function linkTarget(link) {
  const text = fs.readlinkSync(link);
  return placeOf(
    path.isAbsolute(text)
      ? text
      : `${fs.realpathSync(path.dirname(link))}/${text}`
  );
}

/** True for the top folder of a toolbox clone, a fork's or an older one's too. */
export function isToolbox(dir) {
  try {
    const { name } = JSON.parse(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8')
    );
    return (
      /(^|\/)tech-lead-stack(-workspace)?$/.test(name) &&
      fs.statSync(path.join(dir, 'install.sh')).isFile() &&
      fs.statSync(path.join(dir, '.ai', 'skills')).isDirectory()
    );
  } catch {
    return false;
  }
}

/** True when `file` lies in a toolbox. The project itself never counts as one. */
function inToolbox({ file, project }) {
  const inProject = within(file, project);
  for (let dir = file; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    // A file of the project is the user's, also when the project lies in a clone.
    if (inProject && dir === project) return false;
    if (dir === thisClone || isToolbox(dir)) return true;
  }
  return false;
}

export function linkState({ link, project }) {
  const file = linkTarget(link);
  if (inToolbox({ file, project: fs.realpathSync(project) })) return 'ours';
  return fs.existsSync(link) ? 'theirs' : 'dangling';
}

function targetLine({ kind, path: rel, source = '', label }, project) {
  const file = path.join(project, rel);
  const isLink = fs
    .lstatSync(file, { throwIfNoEntry: false })
    ?.isSymbolicLink();
  const state = isLink ? linkState({ link: file, project }) : '';
  const text = isLink
    ? fs.readlinkSync(file).replace(/\p{Cc}/gu, '?') // one line, no separator
    : '';
  return [kind, rel, source, label, state, text].join('\x1f');
}

if (isMain(import.meta.url)) {
  const [command, folder, link] = process.argv.slice(2);
  if (command === 'targets' && folder) {
    // Worked out in full before a line is printed: cleanup.sh removes links
    // while it reads, and one link can lead through another.
    const lines = projectTargets.map((target) => targetLine(target, folder));
    console.log(lines.join('\n'));
  } else if (command === 'state' && folder && link) {
    console.log(linkState({ link, project: folder }));
  } else if (command === 'is-toolbox' && folder) {
    const yes = fs.realpathSync(folder) === thisClone || isToolbox(folder);
    process.exitCode = yes ? 0 : 1;
  } else if (command === 'servers' && folder && link) {
    console.log(serversNaming(folder, [link, thisClone]).join(', '));
  } else {
    console.error(
      'Usage: toolbox-link.mjs targets <project> | state <project> <link> | is-toolbox <folder> | servers <file> <clone>'
    );
    process.exitCode = 1;
  }
}
