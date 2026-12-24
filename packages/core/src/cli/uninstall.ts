/**
 * `tech-lead-stack uninstall`: undoes what `init` did. It previews by default;
 * `--apply` makes the changes. Only what init added is touched: npx server
 * entries and copied files nobody changed. A gateway's entry is never edited.
 * Your settings file (it may hold keys) and RTK (a separate tool) stay.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MANIFEST_FILE,
  readManifest,
  removeOwned,
  upgradeNoteFile,
} from '../install/copies.mjs';
import {
  adapterFor,
  guardNotes,
  hookEditorFacts,
  removeGuardHome,
} from '../install/editors/index.mjs';
import { waitForLock } from '../install/lock.mjs';
import { findRepoRoot } from '../lib/skills/repo-root.js';
import { readEditors } from './editor-config.js';
import { removeServer } from './editor-write.js';
import { folderIsFile, folderIsFileSaid } from './settings-file.js';
import {
  type UninstallChange,
  describeHookRemoval,
  describeUninstall,
  planHookRemoval,
  planUninstall,
} from './uninstall-plan.js';

const SETTINGS_FILE = path.join(os.homedir(), '.tech-lead-stack', '.env');
const EVENTS_FOLDER = path.join(os.homedir(), '.tech-lead-stack', 'events');
// The toolbox this program runs from. A recorded file inside it is the
// toolbox's own (an `init` run inside a clone once recorded its launchers),
// and is kept. Found without loading the settings files.
const toolboxRoot = findRepoRoot(path.dirname(fileURLToPath(import.meta.url)));

async function applyChange(change: UninstallChange): Promise<void> {
  const { target } = change;
  if (change.action === 'remove-server') {
    await removeServer({ target, name: change.name });
  }
}

export async function runUninstall({
  args,
}: {
  args: string[];
}): Promise<number> {
  const apply = args.includes('--apply');
  // The install record and the refresh lock live in that folder too.
  const fileFolder = folderIsFile(SETTINGS_FILE);
  if (fileFolder) {
    console.error(folderIsFileSaid(fileFolder, 'uninstall'));
    return 1;
  }
  const changes = planUninstall(readEditors());
  const manifest = readManifest();
  const files = removeOwned({ manifest, apply: false, root: toolboxRoot });
  const toApply = changes.filter((c) => c.action === 'remove-server');
  const hooks = planHookRemoval(hookEditorFacts());

  console.log(apply ? 'Removing Tech-Lead Stack:\n' : 'This would remove:\n');
  for (const change of changes) console.log(`  • ${describeUninstall(change)}`);
  for (const hook of hooks) console.log(`  • ${describeHookRemoval(hook)}`);
  if (files.removed.length > 0) {
    console.log(
      `  • ${files.removed.length} files init wrote (commands, skills, workflows, .ai/rtk-run)`
    );
  }
  for (const file of files.kept)
    console.log(`  · kept, you changed it: ${file}`);
  if (toApply.length + hooks.length + files.removed.length === 0) {
    console.log('  Nothing that init installed was found.');
  }
  if (fs.existsSync(SETTINGS_FILE))
    console.log(
      `  · kept: your settings file ${SETTINGS_FILE} (delete it yourself if you no longer need the keys in it)`
    );
  if (fs.existsSync(EVENTS_FOLDER))
    console.log(
      `  · kept: ${EVENTS_FOLDER}, usage events waiting to be sent to your metrics server (delete it yourself if you no longer want them sent)`
    );
  console.log('  · kept: RTK, a separate tool other things may use');

  if (!apply) {
    console.log('\nNothing was changed. Run again with --apply to do it.');
    return 0;
  }

  let failed = 0;
  for (const change of toApply) {
    try {
      await applyChange(change);
    } catch (err) {
      failed += 1;
      console.log(`  ✗ ${change.target.label}: ${(err as Error).message}`);
    }
  }
  for (const hook of hooks) {
    try {
      adapterFor(hook.editor)?.remove({ notes: guardNotes() });
    } catch (err) {
      failed += 1;
      console.log(`  ✗ ${hook.label}: ${(err as Error).message}`);
    }
  }
  for (const file of removeGuardHome())
    console.log(
      `  · kept: the read guard, because ${file} still runs it (run uninstall for that profile too)`
    );
  // Under the refresh lock: a session refreshing right now would otherwise
  // save the record again after it is deleted, and rewrite the files.
  const lock = await waitForLock({
    onWait: () =>
      console.log(
        '  … waiting for another tech-lead-stack process to finish updating editor files'
      ),
  });
  try {
    removeOwned({
      manifest: readManifest(),
      apply: true,
      root: toolboxRoot,
    });
    fs.rmSync(MANIFEST_FILE, { force: true });
    fs.rmSync(upgradeNoteFile(), { force: true });
  } finally {
    await lock.release();
  }
  console.log(
    failed > 0
      ? `\nDone, with ${failed} problem(s) above.`
      : '\nDone. Restart your editors to finish.'
  );
  return failed > 0 ? 1 : 0;
}
