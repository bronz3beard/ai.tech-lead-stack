/**
 * The install outputs ("surfaces") a user can choose, and how to render each
 * one from a source root (the npm package or a clone). This is the only place
 * that knows client paths and formats; `init`, `install.sh` and the refresh
 * the MCP server runs at start all render through it.
 *
 * A render is read-only and async: it returns the files the surface should
 * contain, as [{ to, content }], and writes nothing. Adding a client means
 * adding one entry to SURFACES (and its target to targets.mjs).
 *
 * Surface ids are the target ids in targets.mjs. Target paths there are
 * computed for the real home folder; `targetDir` re-roots them at `home` so
 * tests can render into a scratch home.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PACKS } from './copies.mjs';
import { renderCommands } from './ide-commands.mjs';
import { globalTargets } from './targets.mjs';

/** The folder of install target `id` under `home`. */
export function targetDir(id, home = os.homedir()) {
  const target = globalTargets.find((t) => t.id === id);
  if (!target) throw new Error(`unknown install target: ${id}`);
  return path.join(home, path.relative(os.homedir(), target.path));
}

/**
 * Cursor skills: one stub SKILL.md per engineering command in
 * .ai/agent-surfaces.json. The stub is the command's launcher, which holds no
 * skill text: it tells the agent to load the skill with get_skills.
 */
export async function cursorSkillPairs({ root, home = os.homedir() }) {
  const index = path.join(root, '.ai', 'agent-surfaces.json');
  const { entries } = JSON.parse(await fs.readFile(index, 'utf8'));
  const dir = targetDir('cursor-skills', home);
  return entries
    .filter((e) => e.ideEligible && e.domainKey === 'eng' && e.workflowPath)
    .map((e) => ({
      from: path.join(root, e.workflowPath),
      to: path.join(dir, e.name, 'SKILL.md'),
    }));
}

/** Continue prompts: each engineering workflow as a .prompt file. */
export async function continuePromptPairs({ root, home = os.homedir() }) {
  const workflows = path.join(root, '.agents', 'workflows');
  let files = [];
  try {
    files = (await fs.readdir(workflows)).filter((f) => f.endsWith('.md'));
  } catch {
    files = [];
  }
  const dir = targetDir('continue-prompts', home);
  return files.map((file) => ({
    from: path.join(workflows, file),
    to: path.join(dir, file.replace(/\.md$/, '.prompt')),
  }));
}

async function readPairs(pairs, signal) {
  const files = [];
  for (const { from, to } of pairs) {
    signal?.throwIfAborted();
    files.push({ to, content: await fs.readFile(from) });
  }
  return files;
}

/** Each surface: the editor (as `init --ide` names it) it serves, and its render. */
export const SURFACES = {
  'claude-code-commands': {
    editor: 'claude-code',
    async render({ root, home, options, signal }) {
      const { files } = await renderCommands({
        sourceDir: root,
        server: options.server,
        // A surface recorded before packs existed was written with every skill.
        packs: options.packs ?? PACKS,
        signal,
      });
      const dir = targetDir('claude-code-commands', home);
      return files.map((f) => ({
        to: path.join(dir, f.name),
        content: f.content,
      }));
    },
  },
  'cursor-skills': {
    editor: 'cursor',
    render: async ({ root, home, signal }) =>
      readPairs(await cursorSkillPairs({ root, home }), signal),
  },
  'continue-prompts': {
    editor: 'continue',
    render: async ({ root, home, signal }) =>
      readPairs(await continuePromptPairs({ root, home }), signal),
  },
};

/**
 * The surfaces an explicit install should leave in place: the ones `chosen`
 * this run, plus recorded ones whose editor this run did not look at, so
 * `init --ide cursor` never drops the Claude Code commands. A recorded
 * surface is dropped only when its editor was evaluated and not chosen.
 * Recorded file lists are not carried over (reconcile rebuilds them), nor is
 * `domains`, the field `packs` replaced.
 */
export function selectSurfaces({ chosen, recorded, evaluatedEditors }) {
  const chosenIds = new Set(chosen.map((s) => s.id));
  const kept = (recorded ?? [])
    .filter(
      (s) =>
        SURFACES[s.id] &&
        !chosenIds.has(s.id) &&
        !evaluatedEditors.includes(SURFACES[s.id].editor)
    )
    .map((surface) =>
      Object.fromEntries(
        Object.entries(surface).filter(
          ([key]) => key !== 'files' && key !== 'domains'
        )
      )
    );
  return [...chosen, ...kept];
}

/**
 * The files recorded surface `surface` ({ id, ...options }) should contain
 * when rendered from `root`.
 */
export async function renderSurface({ surface, root, home, signal }) {
  const entry = SURFACES[surface.id];
  if (!entry) throw new Error(`unknown surface: ${surface.id}`);
  return entry.render({
    root,
    home: home ?? os.homedir(),
    options: surface,
    signal,
  });
}
