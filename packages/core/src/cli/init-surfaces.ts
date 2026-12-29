/**
 * The parts of `tech-lead-stack init` beyond the MCP connection: Claude Code's
 * /tls:* commands, Cursor skills, Continue prompts, the project's workflow
 * files and .ai/rtk-run, and RTK. Each is a step with a one-line description
 * for the plan and an `apply` that reports what it did.
 *
 * Files are copied, not linked: npx runs the package from a cache folder npm
 * may clear. copies.mjs records each copy, so re-running init refreshes them
 * and `uninstall` removes only what init wrote and nobody changed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { profilesUsingCommands } from '../install/claude-profiles.mjs';
import { installSurfaces } from '../install/reconcile.mjs';
import {
  enableForClaudeCode,
  findRtk,
  installRtk,
  managedByPackageManager,
  rtkVersionAt,
  RTK_DEFAULT_DIR,
} from '../install/rtk-install.mjs';
import { RTK_VERSION } from '../install/rtk-pin.mjs';
import { rtkRunPath, writeRtkRunStub } from '../install/rtk-run.mjs';
import { claudeProfileDir } from '../install/targets.mjs';
import { packageVersion } from '../install/version.mjs';
import { projectSurface, selectSurfaces } from '../install/surfaces.mjs';
import {
  type EditorChange,
  SERVER_NAME,
  commandServer,
  npmPackage,
  servesPromptCommands,
  describeRtk,
  planRtk,
} from './init-plan.js';
import { findToolboxEntries, versionAtLeast } from './doctor-checks.js';

/** A recorded install output (see install/surfaces.mjs). */
type Surface = {
  id: string;
  server?: string;
  packs?: string[];
  projects?: string[];
  files?: string[];
};

type Manifest = {
  version: string | null;
  files: Record<string, string>;
  source?: unknown;
  surfaces?: Surface[] | null;
  lastRefresh?: unknown;
};

export interface Step {
  /** Short name shown next to the result, e.g. "Cursor skills". */
  label: string;
  describe: string;
  apply: () => Promise<string>;
}

/** Editors being connected (or already connected) in this run. */
const setUp = (changes: EditorChange[], editor: string) =>
  changes.some(
    (c) =>
      c.target.editor === editor && !(c.action === 'keep' && !c.connectedAs)
  );

function summarize(results: string[]): string {
  const count = (r: string) => results.filter((x) => x === r).length;
  const parts = [
    `${count('written')} copied`,
    `${count('same')} already current`,
  ];
  if (count('kept') > 0)
    parts.push(`${count('kept')} left alone (yours or a clone's link)`);
  return parts.join(', ');
}

type InstallSummary = {
  written: string[];
  adopted: string[];
  removed: string[];
  kept: { to: string; reason: string }[];
};

function describeInstall(summary: InstallSummary, backupDir: string | null) {
  const parts = [
    `${summary.written.length} written`,
    `${summary.adopted.length} already current`,
  ];
  if (summary.removed.length > 0)
    parts.push(`${summary.removed.length} removed`);
  if (summary.kept.length > 0)
    parts.push(`${summary.kept.length} left alone (yours or a clone's link)`);
  if (backupDir) parts.push(`your edited copies saved in ${backupDir}`);
  return parts.join(', ');
}

function sameFolder(a: string, b: string): boolean {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

function isSymlink(file: string): boolean {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

/** The current folder, when it is a project (a git repository, not home). */
export function projectDirOf(cwd: string): string | null {
  if (cwd === os.homedir() || !fs.existsSync(path.join(cwd, '.git')))
    return null;
  return cwd;
}

/** Why a run in `cwd`, which is no project, copies no project files. */
export function noProjectNote(cwd: string): string {
  let top = path.dirname(cwd);
  while (!projectDirOf(top) && top !== path.dirname(top))
    top = path.dirname(top);
  const why =
    cwd === os.homedir()
      ? 'Your home folder is not a project'
      : `${cwd} is not the top folder of a git repository`;
  return `${why}, so no project files are copied (the workflows and .ai/rtk-run). To add them, run init again in ${projectDirOf(top) ?? 'the top folder of your project'}.`;
}

/** The settings of the profile in use, which `rtk init --global` writes too. */
const claudeSettingsFile = () => path.join(claudeProfileDir(), 'settings.json');

function claudeCodeHasRtkHook(): boolean {
  try {
    const settings = JSON.parse(fs.readFileSync(claudeSettingsFile(), 'utf8'));
    return JSON.stringify(settings.hooks ?? {}).includes('rtk');
  } catch {
    return false;
  }
}

function rtkSteps(changes: EditorChange[]): { steps: Step[]; notes: string[] } {
  const binary = findRtk();
  const version = binary ? rtkVersionAt(binary) : null;
  const plan = planRtk({
    binary,
    version,
    pinned: RTK_VERSION,
    managed: binary ? managedByPackageManager(binary) : false,
    defaultDir: RTK_DEFAULT_DIR,
  });
  const line = describeRtk(plan, RTK_VERSION);
  const steps: Step[] = [];
  const notes: string[] = [];

  if (plan.action === 'managed' && line) notes.push(line);
  if (plan.action === 'install' && line) {
    steps.push({
      label: 'RTK',
      describe: line,
      apply: async () => {
        const installed = await installRtk(plan.dir);
        const running = findRtk();
        const runningVersion = running ? rtkVersionAt(running) : null;
        if (!runningVersion || !versionAtLeast(runningVersion, RTK_VERSION)) {
          return `installed ${installed}, but another copy runs first; add ${plan.dir} to the front of your PATH`;
        }
        return `RTK ${runningVersion} is ready`;
      },
    });
  }
  if (
    setUp(changes, 'claude-code') &&
    plan.action !== 'managed' &&
    !claudeCodeHasRtkHook()
  ) {
    steps.push({
      label: 'RTK in Claude Code',
      describe: `RTK: turn it on for Claude Code (adds its hook to ${claudeSettingsFile()})`,
      apply: async () => {
        const rtk = findRtk();
        if (!rtk) throw new Error('RTK is not installed');
        enableForClaudeCode(rtk);
        return 'Claude Code now runs commands through RTK';
      },
    });
  }
  return { steps, notes };
}

/** Everything beyond the MCP connections, as plan steps plus notes to show. */
export function planSurfaces({
  changes,
  root,
  projectDir,
  manifest,
  rtk,
  packs,
}: {
  changes: EditorChange[];
  root: string;
  projectDir: string | null;
  manifest: Manifest;
  rtk: boolean;
  /** The packs this install ends up with (recorded ones plus this run's). */
  packs: string[];
}): { steps: Step[]; notes: string[] } {
  const steps: Step[] = [];
  const notes: string[] = [];

  // Editor files (Claude Code commands, Cursor skills, Continue prompts) are
  // rendered, reconciled and recorded together, so the record says exactly
  // what this install chose.
  const chosen: Surface[] = [];
  const wanted: string[] = [];
  const server = commandServer(changes);
  if (server) {
    chosen.push({ id: 'claude-code-commands', server });
    wanted.push(
      `Claude Code: the /tls:* commands, calling the toolbox through "${server}"`
    );
  } else if (
    changes.some(
      (c) => c.target.editor === 'claude-code' && servesPromptCommands(c)
    )
  ) {
    // Profiles can share one command folder. The files go only when no other
    // profile still runs its /tls:* commands from them.
    const recorded = manifest.surfaces?.find(
      (s) => s.id === 'claude-code-commands'
    );
    const users = recorded?.server
      ? profilesUsingCommands({
          server: recorded.server,
          isReplaced: (config: unknown) =>
            findToolboxEntries(config).some((e) => e.name === SERVER_NAME),
        })
      : [];
    if (recorded && users.length > 0) {
      chosen.push({ id: recorded.id, server: recorded.server });
      wanted.push(
        'Claude Code: slash commands come from the "tls" server as /tls:<skill> (MCP); the earlier command files stay for now'
      );
      notes.push(
        `Claude Code: another profile still uses the command files (${users.map((u) => u.dir).join(', ')}). Until it has the "tls" server too, this profile lists each command twice. Run this same init once more ${users.map((u) => u.howToRun).join(', and once ')}.`
      );
    } else {
      wanted.push(
        'Claude Code: slash commands come from the "tls" server as /tls:<skill> (MCP), so no command files (earlier ones are removed)'
      );
    }
  }
  if (setUp(changes, 'cursor')) {
    chosen.push({ id: 'cursor-skills' });
    wanted.push('Cursor: the skills in ~/.cursor/skills');
  }
  if (setUp(changes, 'continue')) {
    chosen.push({ id: 'continue-prompts' });
    wanted.push('Continue: the workflows in ~/.continue/prompts');
  }
  // The launchers this project gets are a surface too (project-workflows),
  // so copies of skills that no longer ship, or of a pack this install does
  // not have, are removed with the rest.
  const agentsDir = projectDir ? path.join(projectDir, '.agents') : null;
  const isToolbox = projectDir !== null && sameFolder(projectDir, root);
  const copyInto = agentsDir !== null && !isSymlink(agentsDir) && !isToolbox;
  if (isToolbox) {
    notes.push(
      'This folder is the toolbox itself: its workflows are the source, so nothing is copied here.'
    );
  } else if (agentsDir && copyInto) {
    wanted.push(
      `This project: copy the workflows into ${agentsDir} (Antigravity and Gemini read them there)`
    );
  } else if (agentsDir) {
    notes.push(
      'This project: workflows are already linked from a clone (.agents); left as is.'
    );
  }
  const evaluatedEditors = changes.map((c) => c.target.editor);
  if (chosen.length > 0 || copyInto || (manifest.surfaces?.length ?? 0) > 0) {
    steps.push({
      label: copyInto ? 'Editor and project files' : 'Editor files',
      describe: wanted.length > 0 ? wanted.join('; ') : 'Editor files: tidy up',
      apply: async () => {
        // Selected here, not when planning: init re-reads the record under the
        // lock just before this runs, and another install may have recorded a
        // surface meanwhile that must not be treated as dropped.
        // Every surface gets this run's packs, also one carried over from an
        // editor this run did not look at: `init --pm` adds the pack everywhere.
        const project: Surface | null = await projectSurface({
          record: manifest,
          add: copyInto && projectDir ? [projectDir] : [],
          root,
        });
        const recorded = [
          ...(manifest.surfaces ?? []).filter((s) => s.id !== project?.id),
          ...(project ? [project] : []),
        ];
        const selected: Surface[] = selectSurfaces({
          chosen: project ? [...chosen, project] : chosen,
          recorded,
          evaluatedEditors,
        });
        const surfaces = selected.map((s) => ({ ...s, packs }));
        const result = await installSurfaces({
          record: { ...manifest, surfaces: recorded },
          surfaces,
          root,
        });
        Object.assign(manifest, result.record);
        if (result.error) throw new Error(result.error);
        return describeInstall(result.summary, result.backupDir);
      },
    });
  }
  if (projectDir) {
    // lstat, not existsSync: a dangling link from a moved clone is still a link.
    // Nothing is ever written through the link: it points into a clone.
    if (isSymlink(path.join(projectDir, '.ai'))) {
      notes.push(
        fs.existsSync(rtkRunPath(projectDir))
          ? 'This project: .ai is linked from a clone, so ./.ai/rtk-run already runs stack tools; left as is.'
          : 'This project: .ai is linked, but ./.ai/rtk-run is missing there (the clone moved or is older); in the clone run git pull and install.sh --link . for this project, or delete the .ai link and run init again.'
      );
    } else {
      steps.push({
        label: 'Stack tool runner',
        describe: `This project: add ${rtkRunPath(projectDir)}, which runs the stack tools the npm package ships and says which ones need a clone`,
        apply: async () =>
          summarize([
            writeRtkRunStub({
              projectDir,
              manifest,
              spec: npmPackage(await packageVersion()),
            }),
          ]),
      });
    }
  }
  if (rtk) {
    const found = rtkSteps(changes);
    steps.push(...found.steps);
    notes.push(...found.notes);
  }
  return { steps, notes };
}
