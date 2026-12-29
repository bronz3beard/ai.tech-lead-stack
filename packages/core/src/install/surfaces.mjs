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

import { PACKS, throughLink } from './copies.mjs';
import {
  menuLine,
  readEntries,
  renderCommands,
  yamlQuote,
} from './ide-commands.mjs';
import { globalTargets } from './targets.mjs';

const exists = (file) =>
  fs.access(file).then(
    () => true,
    () => false
  );

/** The folder of install target `id` under `home`. */
export function targetDir(id, home = os.homedir()) {
  const target = globalTargets.find((t) => t.id === id);
  if (!target) throw new Error(`unknown install target: ${id}`);
  return path.join(home, path.relative(os.homedir(), target.path));
}

/**
 * The registry entry of every launcher file, by its path from the root. A
 * root with no registry gives an empty map, and each launcher then follows its
 * folder.
 */
async function registryLaunchers(root) {
  const known = new Map();
  if (!(await exists(path.join(root, '.ai', 'agent-surfaces.json'))))
    return known;
  for (const entry of await readEntries(root)) {
    if (entry.workflowPath) known.set(entry.workflowPath, entry);
  }
  return known;
}

/** What a command's file says in the editor's menu: its menu line (R-4). */
const menuDescription = (entry) => (entry?.summary ? menuLine(entry) : null);

const LAUNCHER_FOLDERS = {
  workflows: 'developer',
  'pm-workflows': 'pm',
  'hr-workflows': 'hr',
};

/**
 * The launchers of `packs`, as [{ dir, file, from, entry }]. A launcher's pack
 * is that of the skill it loads (`entry`, from the registry); a launcher the
 * registry does not know (`entry` null) follows its folder.
 */
export async function packLaunchers({ root, packs }) {
  const known = await registryLaunchers(root);
  const launchers = [];
  for (const [dir, folderPack] of Object.entries(LAUNCHER_FOLDERS)) {
    const folder = path.join(root, '.agents', dir);
    const files = await fs.readdir(folder).catch(() => []);
    for (const file of files.filter((f) => f.endsWith('.md')).sort()) {
      const entry = known.get(`.agents/${dir}/${file}`) ?? null;
      if (packs.includes(entry?.pack ?? folderPack))
        launchers.push({ dir, file, from: path.join(folder, file), entry });
    }
  }
  return launchers;
}

/**
 * Cursor skills: one stub SKILL.md per command of `packs` in
 * .ai/agent-surfaces.json. The stub is the command's launcher, which holds no
 * skill text: it tells the agent to load the skill with get_skills.
 */
export async function cursorSkillPairs({
  root,
  home = os.homedir(),
  packs = PACKS,
}) {
  const index = path.join(root, '.ai', 'agent-surfaces.json');
  const { entries } = JSON.parse(await fs.readFile(index, 'utf8'));
  const dir = targetDir('cursor-skills', home);
  return entries
    .filter((e) => e.ideEligible && packs.includes(e.pack) && e.workflowPath)
    .map((e) => ({
      from: path.join(root, e.workflowPath),
      to: path.join(dir, e.name, 'SKILL.md'),
      description: menuDescription(e),
    }));
}

const PROJECT_LAUNCHER = new RegExp(
  `^(.+)[\\\\/]\\.agents[\\\\/](?:${Object.keys(LAUNCHER_FOLDERS).join('|')})[\\\\/][^\\\\/]+\\.md$`
);

/**
 * The launcher copies the record holds in projects, as a surface
 * ({ id, projects, files }), or null when there is no project. It is worked
 * out from the recorded files each time, so copies written before this
 * surface existed are covered; `add` names a project to copy into now.
 * A project whose .agents is a link is left out: that folder is a clone's,
 * and nothing is written or removed through the link. So is the toolbox
 * itself (`root`, by any path to it): its launchers are the source.
 * @param {{ record: { files: Record<string, string> }, add?: string[], root?: string }} options
 */
export async function projectSurface({ record, add = [], root }) {
  const real = (dir) => fs.realpath(dir).catch(() => dir);
  const toolbox = root ? await real(root) : null;
  const byProject = new Map(add.map((project) => [project, []]));
  for (const file of Object.keys(record.files)) {
    const project = file.match(PROJECT_LAUNCHER)?.[1];
    if (project && !(await throughLink(file)))
      byProject.set(project, [...(byProject.get(project) ?? []), file]);
  }
  for (const project of [...byProject.keys()]) {
    const agents = await fs
      .lstat(path.join(project, '.agents'))
      .catch(() => null);
    if (agents?.isSymbolicLink() || (await real(project)) === toolbox)
      byProject.delete(project);
  }
  if (byProject.size === 0) return null;
  return {
    id: 'project-workflows',
    projects: [...byProject.keys()].sort(),
    files: [...byProject.values()].flat().sort(),
  };
}

/** Continue prompts: each launcher of `packs` as a .prompt file. */
export async function continuePromptPairs({
  root,
  home = os.homedir(),
  packs = PACKS,
}) {
  const dir = targetDir('continue-prompts', home);
  return (await packLaunchers({ root, packs })).map(
    ({ file, from, entry }) => ({
      from,
      to: path.join(dir, file.replace(/\.md$/, '.prompt')),
      description: menuDescription(entry),
    })
  );
}

/** What a surface renders when its options name no packs. */
const DEVELOPER_ONLY = ['developer'];

/**
 * A launcher's bytes with its frontmatter `description` (one line, or a folded
 * block) replaced by `line`; the rest is left as it is.
 */
function withDescription(content, line) {
  const text = content.toString('utf8');
  const end = text.indexOf('\n---\n');
  if (!text.startsWith('---\n') || end === -1) return content;
  const head = text
    .slice(0, end + 1)
    .replace(
      /^description:.*\n(?:[ \t]+.*\n)*/m,
      () => `description: ${yamlQuote(line)}\n`
    );
  return Buffer.from(head + text.slice(end + 1));
}

async function readPairs(pairs, signal) {
  const files = [];
  for (const { from, to, description } of pairs) {
    signal?.throwIfAborted();
    const content = await fs.readFile(from);
    files.push({
      to,
      content: description ? withDescription(content, description) : content,
    });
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
        packs: options.packs ?? DEVELOPER_ONLY,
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
    render: async ({ root, home, options, signal }) =>
      readPairs(
        await cursorSkillPairs({
          root,
          home,
          packs: options.packs ?? DEVELOPER_ONLY,
        }),
        signal
      ),
  },
  'continue-prompts': {
    editor: 'continue',
    render: async ({ root, home, options, signal }) =>
      readPairs(
        await continuePromptPairs({
          root,
          home,
          packs: options.packs ?? DEVELOPER_ONLY,
        }),
        signal
      ),
  },
  // Launcher copies in projects (<project>/.agents; Antigravity and Gemini
  // read them there). No editor: an `--ide` choice never drops it. A file in
  // a project that is not ours is kept, even by an install (`theirs`).
  'project-workflows': {
    editor: null,
    async render({ root, options, signal }) {
      const launchers = await packLaunchers({
        root,
        packs: options.packs ?? DEVELOPER_ONLY,
      });
      const pairs = [];
      for (const project of options.projects ?? []) {
        if (!(await exists(project))) continue; // deleted or moved
        for (const { dir, file, from } of launchers)
          pairs.push({ from, to: path.join(project, '.agents', dir, file) });
      }
      const files = await readPairs(pairs, signal);
      return files.map((f) => ({ ...f, theirs: 'keep' }));
    },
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
