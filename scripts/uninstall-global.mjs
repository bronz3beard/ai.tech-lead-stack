#!/usr/bin/env node
/**
 * Remove the machine-wide state install.sh wrote: MCP registrations, generated
 * slash commands, symlinked skills and prompts, the shell alias, and the
 * install record when it is this clone's.
 *
 * This is deliberately NOT part of the default clean. One global install serves
 * every linked project, so unlinking a single project must never unregister the
 * machine. cleanup.sh only calls this when the user passes --global.
 *
 * Targets come from packages/core/src/install/targets.mjs so the installer and
 * the cleaner can never drift apart.
 *
 * Usage:
 *   node scripts/uninstall-global.mjs --source <repo root> [--apply] [--json]
 *
 * Defaults to a dry run. --apply is required to delete anything.
 */

import fs from 'node:fs';
import path from 'node:path';
import { removeContinueServers } from '../packages/core/src/install/continue-config.mjs';
import {
  inToolboxSync,
  MANIFEST_FILE,
  ownership,
  PACKS,
  readManifest,
  upgradeNoteFile,
  writeManifest,
} from '../packages/core/src/install/copies.mjs';
import { waitForLock } from '../packages/core/src/install/lock.mjs';
import { replaceKeepingMode } from '../packages/core/src/install/mcp-json.mjs';
import { renderSurface } from '../packages/core/src/install/surfaces.mjs';
import {
  globalTargets,
  aliasLine,
} from '../packages/core/src/install/targets.mjs';
import { linkTarget, namesFolder, within } from './toolbox-link.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    args[key] = next && !next.startsWith('--') ? ((i += 1), next) : true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const apply = args.apply === true;
const sourceDir =
  typeof args.source === 'string' ? path.resolve(args.source) : null;

if (!sourceDir) {
  console.error('Error: --source <repo root> is required.');
  process.exit(1);
}

const realSource = fs.realpathSync(sourceDir);
/** This clone's folder as given and by its real path: installs wrote either. */
const roots = [...new Set([sourceDir, realSource])];

const namesClone = (value) => namesFolder(value, roots);

/** True when the link at `file` points into this clone. */
const linksToClone = (file) => within(linkTarget(file), realSource);

// The Cursor stubs this clone writes, by command name, for every pack: the
// launcher with its menu line as description (install/surfaces.mjs). A clone
// with no registry renders none; a stub from an older install, the launcher
// as it is, is still recognised below.
const cursorStubs = new Map(
  (
    await renderSurface({
      surface: { id: 'cursor-skills', packs: PACKS },
      root: sourceDir,
    }).catch(() => [])
  ).map((file) => [path.basename(path.dirname(file.to)), file.content])
);

const actions = [];
const record = (label, detail) => actions.push({ label, detail });
/** Something found and deliberately left alone, such as the user's gateway. */
const keep = (label, detail) => actions.push({ label, detail, kept: true });

/**
 * Saves the file as it is now to <file>.bak, as the installer does. An older
 * .bak with other content is first moved to <file>.bak.1, .bak.2 and so on, so
 * no copy is lost.
 */
function backup(file) {
  const copy = `${file}.bak`;
  if (fs.existsSync(copy)) {
    if (fs.readFileSync(copy).equals(fs.readFileSync(file))) return;
    let n = 1;
    while (fs.existsSync(`${copy}.${n}`)) n += 1;
    fs.renameSync(copy, `${copy}.${n}`);
  }
  fs.copyFileSync(file, copy);
}

/**
 * Reports what goes from `target`'s file and, with --apply, saves a copy of
 * the file and then changes it. A file that cannot be saved is not changed.
 */
function edit({ target, detail, write }) {
  if (apply) {
    try {
      backup(target.path);
      write();
    } catch (err) {
      keep(target.label, `not changed (${err.message}): ${target.path}`);
      return;
    }
  }
  record(target.label, detail);
}

/** Remove any mcpServers entry whose config points at this checkout. */
function cleanMcpEntry(target) {
  if (!fs.existsSync(target.path)) return;

  let config;
  try {
    config = JSON.parse(fs.readFileSync(target.path, 'utf8') || '{}');
  } catch {
    keep(target.label, `SKIPPED (unparseable JSON): ${target.path}`);
    return;
  }

  const servers = config.mcpServers;
  if (!servers || typeof servers !== 'object') return;

  const ours = Object.keys(servers).filter((name) => namesClone(servers[name]));
  if (ours.length === 0) return;

  // A gateway that starts this checkout through DOWNSTREAM_MCP is the user's
  // own server, even when its other settings also name the checkout: it is
  // never edited. Say which setting to delete by hand.
  const isGateway = (name) =>
    namesClone(String(servers[name].env?.DOWNSTREAM_MCP ?? ''));
  const removed = ours.filter((name) => !isGateway(name));
  for (const name of ours.filter(isGateway))
    keep(
      target.label,
      `${name} (a gateway, left as is: to detach the toolbox, delete DOWNSTREAM_MCP from it by hand) in ${target.path}`
    );
  if (removed.length === 0) return;
  for (const name of removed) delete servers[name];
  // Only our keys are touched; account and session state in the same file survive.
  edit({
    target,
    detail: `${removed.join(', ')} in ${target.path}`,
    write: () =>
      replaceKeepingMode(target.path, `${JSON.stringify(config, null, 2)}\n`),
  });
}

/** Remove Continue's list items (or legacy map keys) that point at this checkout. */
function cleanYamlEntry(target) {
  if (!fs.existsSync(target.path)) return;

  let result;
  try {
    result = removeContinueServers(
      fs.readFileSync(target.path, 'utf8'),
      namesClone
    );
  } catch (err) {
    keep(target.label, `SKIPPED (${err.message}): ${target.path}`);
    return;
  }
  if (result.removed.length === 0) return;

  edit({
    target,
    detail: `${result.removed.join(', ')} in ${target.path}`,
    write: () => replaceKeepingMode(target.path, result.text),
  });
}

/**
 * Remove a directory of generated output we own outright, unless the install
 * record says that another install wrote what is in it.
 */
function cleanDirectory(target) {
  if (!fs.existsSync(target.path)) return;
  if (
    !recordIsOurs &&
    Object.keys(installed.files).some(
      (file) =>
        within(file, target.path) && ownership(file, installed) === 'ours'
    )
  ) {
    keep(target.label, `written by another install: ${target.path}`);
    return;
  }
  const count = fs.readdirSync(target.path).length;
  record(target.label, `${count} file(s) in ${target.path}`);
  if (apply) fs.rmSync(target.path, { recursive: true, force: true });
}

/** True for a file `init` copied from this clone and nobody changed since. */
const copiedByInit = (file) =>
  recordIsOurs && ownership(file, installed) === 'ours';

/**
 * Remove only what this clone put inside a shared directory: symlinks into it,
 * its stubs, and the files its `init` copied.
 */
function cleanGlobDir(target) {
  if (!fs.existsSync(target.path)) return;

  const owned = [];
  for (const name of fs.readdirSync(target.path)) {
    const entry = path.join(target.path, name);
    try {
      const stat = fs.lstatSync(entry);
      if (!stat.isSymbolicLink()) {
        // Cursor nests one directory deep: <skill>/SKILL.md
        if (stat.isDirectory()) {
          const inner = path.join(entry, 'SKILL.md');
          if (!fs.existsSync(inner)) continue;
          // An older install's link into this clone, the stub install.sh
          // writes now, or an older stub: a copy of the command's launcher.
          const bytes = fs.lstatSync(inner).isSymbolicLink()
            ? null
            : fs.readFileSync(inner);
          const ours =
            bytes === null
              ? linksToClone(inner)
              : copiedByInit(inner) ||
                cursorStubs.get(name)?.equals(bytes) ||
                bytes.equals(
                  fs.readFileSync(
                    path.join(sourceDir, '.agents', 'workflows', `${name}.md`)
                  )
                );
          if (ours) owned.push(entry);
        } else if (copiedByInit(entry)) {
          owned.push(entry);
        }
        continue;
      }
      if (linksToClone(entry)) owned.push(entry);
    } catch {
      /* unreadable entry: leave it alone */
    }
  }

  if (owned.length === 0) return;
  record(
    target.label,
    `${owned.length} link(s), stub(s) or copied file(s) in ${target.path}`
  );
  if (apply)
    for (const entry of owned)
      fs.rmSync(entry, { recursive: true, force: true });
}

/** Strip the alias line (and the comment above it) from a shell rc file. */
function cleanRcAlias(target) {
  if (!fs.existsSync(target.path)) return;

  const wanted = roots.map(aliasLine);
  const lines = fs.readFileSync(target.path, 'utf8').split('\n');
  const index = lines.findIndex((line) => wanted.includes(line.trim()));
  if (index === -1) return;

  let from = index;
  // install.sh writes a "# Tech-Lead Stack..." comment immediately above it.
  if (from > 0 && lines[from - 1].trim().startsWith('# Tech-Lead Stack'))
    from -= 1;
  if (from > 0 && lines[from - 1].trim() === '') from -= 1;
  lines.splice(from, index - from + 1);
  edit({
    target,
    detail: target.path,
    write: () => fs.writeFileSync(target.path, lines.join('\n')),
  });
}

/**
 * Remove the install record (~/.tech-lead-stack/installed.json), so that no
 * later start of this clone's server writes the editor files again. Another
 * install's record stays. Files `init` copied into projects are not
 * machine-wide: while there are any, the record stays with only those in it,
 * because `uninstall` needs it to remove them.
 */
function cleanRecord() {
  if (!fs.existsSync(MANIFEST_FILE)) return;
  if (!recordIsOurs) {
    const whose = installed.source
      ? `another install's (${installed.source.root ?? 'npm'})`
      : 'it does not say which install wrote it';
    keep(
      'Install record',
      `${whose}: ${MANIFEST_FILE}. If you want it gone too: npx -y tech-lead-stack@latest uninstall --apply`
    );
    return;
  }
  const machineWide = globalTargets.filter(
    (t) => t.kind === 'directory' || t.kind === 'glob-dir'
  );
  const inProjects = Object.entries(installed.files).filter(
    ([file]) =>
      !machineWide.some((t) => within(file, t.path)) &&
      !inToolboxSync(file, sourceDir) &&
      ownership(file, installed) === 'ours'
  );
  if (inProjects.length > 0) {
    keep(
      'Install record',
      `${MANIFEST_FILE}, for the ${inProjects.length} file(s) init copied into projects. To remove those too: node "${sourceDir}/packages/core/dist/mcp-server.mjs" uninstall --apply`
    );
    if (apply)
      writeManifest({
        ...installed,
        files: Object.fromEntries(inProjects),
        surfaces: (installed.surfaces ?? []).filter(
          (s) => s.id === 'project-workflows'
        ),
      });
    return;
  }
  record('Install record', MANIFEST_FILE);
  if (!apply) return;
  fs.rmSync(MANIFEST_FILE, { force: true });
  fs.rmSync(upgradeNoteFile(), { force: true });
}

const isOurRecord = ({ source }) =>
  source?.kind === 'clone' && source.root === realSource;

let installed = readManifest();
let recordIsOurs = isOurRecord(installed);
// A session that is refreshing now would write the files and the record again.
const lock =
  apply && recordIsOurs
    ? await waitForLock({
        onWait: () =>
          console.log(
            '   … waiting for another tech-lead-stack process to finish updating editor files'
          ),
      }).catch((err) => {
        console.error(`Error: ${err.message}. Nothing was changed.`);
        process.exit(1);
      })
    : null;
if (lock) {
  installed = readManifest();
  recordIsOurs = isOurRecord(installed);
}

for (const target of globalTargets) {
  switch (target.kind) {
    case 'mcp-entry':
      cleanMcpEntry(target);
      break;
    case 'yaml-entry':
      cleanYamlEntry(target);
      break;
    case 'directory':
      cleanDirectory(target);
      break;
    case 'glob-dir':
      cleanGlobDir(target);
      break;
    case 'rc-alias':
      cleanRcAlias(target);
      break;
    default:
      break;
  }
}
cleanRecord();
await lock?.release();

if (args.json) {
  console.log(JSON.stringify(actions));
} else if (actions.length === 0) {
  console.log('   - No global tech-lead-stack state found.');
} else {
  const verb = apply ? 'Removed' : 'Would remove';
  for (const a of actions)
    console.log(
      a.kept
        ? `   • ${apply ? 'Kept' : 'Would keep'}: ${a.label} — ${a.detail}`
        : `   ${apply ? '🗑️ ' : '•'} ${verb}: ${a.label} — ${a.detail}`
    );
}

process.exit(0);
