import * as fs from 'fs/promises';
import * as path from 'path';
import { z } from 'zod';

import {
  CodeIndexError,
  describeSelection,
  embedText,
  EmbeddingUnavailableError,
  ensureRepoMap,
  INLINE_REEMBED_MAX_FILES,
  INLINE_REEMBED_TIMEOUT_MS,
  lastBuildOutcome,
  loadIndex,
  MAX_FILE_BYTES,
  requestBuild,
  runningBuild,
  type BuildOutcome,
  type Selection,
  selectFiles,
  semanticSearch,
  skippedNote,
  staleFiles,
  textSearch,
} from '../../lib/code-index/code-index';
import {
  chooseFolder,
  type Project,
  nearestRepoFolder,
  PathRefusedError,
  resolveProject,
  resolveReadTarget,
  resolveWriteTarget,
} from '../../lib/code-index/project';
import { skillSourceRefusal } from '../../lib/skills/skill-source-paths';
import { scanStack } from '../../lib/stack/scan';
import { stackLine } from '../../lib/stack/stack';
import { untilAborted } from '../../lib/until-aborted';
import { track } from '../in-progress';
import {
  ANSWER_WITHIN_MS,
  ranOutOfTime,
  scanInTime,
  type ToolCall,
} from '../tool-call';
import { withoutNulls } from './without-nulls';

const discoverStackArgs = z.object({ root: z.string().min(1).optional() });
const repoMapArgs = z.object({ tokenBudget: z.number().positive().optional() });
const readRegionArgs = z
  .object({
    path: z.string().min(1),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
  })
  .refine((a) => a.endLine >= a.startLine, {
    path: ['endLine'],
    error: 'endLine is before startLine',
  });
const applyPatchArgs = z.object({
  path: z.string().min(1),
  patch: z.string().min(1),
});
const codeSearchArgs = z.object({
  query: z.string().trim().min(1),
  k: z.number().int().positive().max(50).optional(),
});

const ok = (text: string) => ({
  isError: false,
  content: [{ type: 'text', text }],
});

/** A code-index failure already names its cause and fix; others get a prefix. */
const indexFailure = (tool: string, e: unknown) => ({
  isError: true,
  content: [
    {
      type: 'text',
      text:
        e instanceof CodeIndexError
          ? `${tool}: ${e.message}`
          : `${tool} failed: ${(e as Error).message}`,
    },
  ],
});

/** `<tool> was cut short after 100 s: <what is missing>`, for an answer. */
const cutShort = (tool: string, missing: string) =>
  `${tool} was cut short after ${ANSWER_WITHIN_MS / 1000} s, because this folder is very large or slow to read: ${missing}`;

const NO_RESULT_YET =
  'there is no result yet. Fix: call it again in a moment, list generated or vendored folders in .tls-index-ignore, or open a smaller folder as the project.';

const outcomeText = (outcome: BuildOutcome) =>
  outcome.kind === 'held-elsewhere'
    ? `another process (pid ${outcome.pid ?? 'unknown'}) holds the build lock ${outcome.lockFile}`
    : outcome.kind === 'failed'
      ? outcome.message
      : 'built';

/**
 * `done`'s outcome, or null when it takes over INLINE_REEMBED_TIMEOUT_MS.
 * When `signal` aborts, only the waiting ends: the build may serve others.
 */
async function withinTime(
  done: Promise<BuildOutcome>,
  signal: AbortSignal
): Promise<BuildOutcome | null> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), INLINE_REEMBED_TIMEOUT_MS);
  });
  try {
    return await untilAborted(Promise.race([done, timeout]), signal);
  } finally {
    clearTimeout(timer);
  }
}

/** "; last build failed: …" when this process's last build for it failed. */
const lastFailureText = (root: string) => {
  const last = lastBuildOutcome(root);
  return last?.kind === 'failed' ? `; last build failed: ${last.message}` : '';
};

/**
 * "project: <root> (from <source>)", plus a line naming the client roots
 * that are not used when the client sent several.
 */
const projectLines = (project: Project) =>
  [
    `project: ${project.root} (from ${project.source})`,
    project.unusedRoots.length > 0
      ? `the client sent ${project.unusedRoots.length + 1} roots; only the first is used, not: ${project.unusedRoots.join(', ')}`
      : '',
    project.note ?? '',
  ]
    .filter(Boolean)
    .join('\n');

/** The project lines and the selection notes that head every answer. */
const answerHead = (project: Project, selection: Selection) =>
  [projectLines(project), describeSelection(selection)]
    .filter(Boolean)
    .join('\n');

interface PathGuard {
  id?: string;
  action?: string;
  message?: string;
  condition: { diffContains: string[] };
}

/**
 * The project's path guards from `<root>/.ai/hooks/*.json` (those with a
 * `condition.diffContains` glob list). A hooks file that cannot be read or
 * parsed becomes a warning for the answer and the other files still apply;
 * a missing hooks folder means no guards.
 */
async function loadGuards(
  root: string
): Promise<{ guards: PathGuard[]; warnings: string[] }> {
  const hooksDir = path.join(root, '.ai', 'hooks');
  const guards: PathGuard[] = [];
  const warnings: string[] = [];
  let files: string[];
  try {
    files = await fs.readdir(hooksDir);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { guards, warnings };
    warnings.push(
      `could not read the hooks folder ${hooksDir} (${(e as Error).message}), so no path guard was checked. Fix: make it a readable folder.`
    );
    return { guards, warnings };
  }
  for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
    const hookFile = path.join(hooksDir, file);
    try {
      const guard = JSON.parse(await fs.readFile(hookFile, 'utf-8'));
      const globs = guard?.condition?.diffContains;
      if (globs === undefined) continue;
      if (!Array.isArray(globs) || !globs.every((g) => typeof g === 'string')) {
        throw new Error('condition.diffContains is not a list of glob strings');
      }
      guards.push(guard);
    } catch (e) {
      warnings.push(
        `hooks file ${hookFile} was not applied: ${(e as Error).message}. Fix: correct its JSON; the other hooks files were still checked.`
      );
    }
  }
  return { guards, warnings };
}

export class CodebaseHandlers {
  /**
   * `clientRoots`: the MCP client's roots (index.ts clientRoots).
   * `ancestorProject`: the nearest project above the server's working
   * directory (fs-service findProjectRoot).
   * `toolboxRoot`: the folder the server runs from, whose skill sources
   * read_region does not hand out (lib/skills/skill-source-paths).
   */
  constructor(
    private clientRoots: () => Promise<string[]> = async () => [],
    private ancestorProject: () => Promise<string | null> = async () => null,
    private toolboxRoot: () => string | null = () => null
  ) {}

  /**
   * The project every code tool but discover_stack works in (see
   * resolveProject): the MCP client's first root, npm's INIT_CWD (npm
   * --prefix starts the server in the toolbox; INIT_CWD keeps the folder the
   * client launched it from), both used as they are; else the nearest
   * project above the working directory, or the working directory, widened
   * to its git top-level. `requireGit`: refuse a folder git does not cover.
   */
  private project(requireGit: boolean, signal?: AbortSignal): Promise<Project> {
    return resolveProject({
      clientRoots: this.clientRoots,
      ancestorProject: this.ancestorProject,
      requireGit,
      signal,
    });
  }

  /**
   * The repository's stack from the shared table (`lib/stack`): languages
   * with file counts, manifests and whether eval-harness scans them, plus the
   * one-line summary. File names only; no file content is read. Skills call
   * this instead of guessing the stack from manifests.
   *
   * Its folder differs from the other code tools on purpose: an explicit
   * `root` argument is scanned as given (a skill may ask about any folder),
   * else the chosen folder (chooseFolder) as it is, with no git check and no
   * widening, because it reads names only and needs no git listing.
   */
  async handleDiscoverStack(
    args: Record<string, unknown>,
    call: ToolCall = {}
  ) {
    return scanInTime({
      call,
      tool: 'discover_stack',
      scan: (signal) => this.discoverStack(args, signal),
    });
  }

  private async discoverStack(
    args: Record<string, unknown>,
    signal: AbortSignal
  ) {
    const fail = (message: string) => ({
      isError: true,
      content: [{ type: 'text', text: `discover_stack: ${message}` }],
    });
    const parsed = discoverStackArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return fail(z.prettifyError(parsed.error));
    try {
      const stack = await scanStack(
        parsed.data.root
          ? path.resolve(parsed.data.root)
          : (
              await chooseFolder({
                clientRoots: this.clientRoots,
                ancestorProject: this.ancestorProject,
              })
            ).folder,
        signal
      );
      const missing =
        'the counts cover only the files found until then. Fix: pass a smaller folder as `root`.';
      const text = JSON.stringify({
        summary: stackLine(stack),
        stack,
        ...(ranOutOfTime(signal) && {
          incomplete: cutShort('discover_stack', missing),
        }),
      });
      return { isError: false, content: [{ type: 'text', text }] };
    } catch (error) {
      return fail((error as Error).message);
    }
  }

  /**
   * Serves a high-level structural map of the repository (top-level symbols
   * per file), the first step in codebase discovery. The map is built when
   * missing and refreshed for changed files before answering (no embeddings
   * needed), from files git would show only. Enforces a soft token budget to
   * protect context windows.
   */
  async handleRepoMap(args: Record<string, unknown>, call: ToolCall = {}) {
    return scanInTime({
      call,
      tool: 'repo_map',
      scan: (signal) => this.repoMap(args, signal),
    });
  }

  private async repoMap(args: Record<string, unknown>, signal: AbortSignal) {
    const parsed = repoMapArgs.safeParse(withoutNulls(args));
    if (!parsed.success) {
      return indexFailure('repo_map', new Error(z.prettifyError(parsed.error)));
    }
    try {
      const budget = parsed.data.tokenBudget ?? 100000;
      const project = await this.project(true, signal);
      const map = await ensureRepoMap(project.root, signal);
      const { selection } = map;

      let text = `${answerHead(project, selection)}\n`;
      if (map.note) text += `${map.note}\n`;
      if (map.unread > 0) {
        const kept = !map.note && !selection.cacheProblem;
        text += `${cutShort('repo_map', `${map.unread} of ${selection.files.length} files were not read yet.`)}${kept ? ' Call repo_map again: it goes on from here.' : ''}\n`;
      }
      text += '\nRepo Map:\n';
      for (const file of map.files) {
        text += `${file.path}:\n`;
        for (const signature of file.signatures) text += `  ${signature}\n`;
      }
      if (map.files.length === 0) {
        text += `No top-level symbols in the ${selection.files.length} files git shows under ${selection.root} (supported extensions, ${MAX_FILE_BYTES} bytes or less each).\n`;
      }

      // Very rough token approximation (4 chars = 1 token)
      if (text.length / 4 > budget) {
        text =
          text.slice(0, budget * 4) + '\n... (truncated due to token budget)';
      }

      return ok(text);
    } catch (e) {
      if (ranOutOfTime(signal)) return ok(cutShort('repo_map', NO_RESULT_YET));
      return indexFailure('repo_map', e);
    }
  }

  /**
   * Semantic search over the local code index (Ollama embeddings), from files
   * git would show only. It always answers: with no index it starts one
   * background build for the project and returns text matches; with a few
   * changed files it re-embeds them first; with many it searches the existing
   * index, says so and refreshes in the background; with Ollama unreachable
   * it says so and returns text matches. A cancelled call stops its own
   * waiting and reading; the background build stops only with the server.
   */
  async handleCodeSearch(args: Record<string, unknown>, call: ToolCall = {}) {
    return scanInTime({
      call,
      tool: 'code_search',
      scan: (signal) =>
        this.codeSearch(args, { signal, stopping: call.stopping }),
    });
  }

  private async codeSearch(
    args: Record<string, unknown>,
    { signal, stopping }: { signal: AbortSignal; stopping?: AbortSignal }
  ) {
    const parsed = codeSearchArgs.safeParse(withoutNulls(args));
    if (!parsed.success) {
      return indexFailure(
        'code_search',
        new Error(z.prettifyError(parsed.error))
      );
    }
    const { query, k = 5 } = parsed.data;
    try {
      const project = await this.project(true, signal);
      const selection = await selectFiles(project.root, signal);
      const root = selection.root;
      const answer = (body: string) =>
        ok(`${answerHead(project, selection)}\n\n${body}`);
      const textAnswer = async (note: string) => {
        const limit = k * 4;
        const hits = await textSearch({ selection, query, limit, signal });
        const lines = hits.map((h) => `${h.path}:${h.line}: ${h.text}`);
        const cut = ranOutOfTime(signal)
          ? `\n${cutShort('code_search', 'not every file was searched.')}`
          : '';
        return answer(
          `${note}${cut}\n\n${lines.length > 0 ? lines.join('\n') : 'No text matches.'}`
        );
      };

      if (selection.cacheProblem) {
        return textAnswer(
          'semantic index is not kept (see "index folder not used" above); results below are text matches.'
        );
      }
      let queryEmbedding: number[];
      try {
        queryEmbedding = await embedText(query, signal);
      } catch (e) {
        if (!(e instanceof EmbeddingUnavailableError)) throw e;
        return textAnswer(
          `Semantic search is unavailable: ${e.message} Results below are text matches.`
        );
      }

      let index = await loadIndex(root);
      let note = '';
      signal.throwIfAborted(); // a call that is over starts no build
      if (!index) {
        const waiting = await this.startBuildNote({
          selection,
          signal,
          stopping,
        });
        if (waiting) return textAnswer(waiting);
        index = await loadIndex(root);
        if (!index) {
          return textAnswer(
            'semantic index could not be read after building; results below are text matches.'
          );
        }
      } else {
        const { changed, removed } = staleFiles(index, selection);
        const stale = changed.length + removed.length;
        if (stale > 0) {
          const inline =
            stale <= INLINE_REEMBED_MAX_FILES && !runningBuild(root);
          const lastFailure = lastFailureText(root);
          const ticket = requestBuild({ selection, signal: stopping });
          void track(ticket.done);
          const outcome = inline ? await withinTime(ticket.done, signal) : null;
          if (outcome?.kind === 'built') {
            index = (await loadIndex(root)) ?? index;
          } else {
            const why = !inline
              ? `refreshing in the background${lastFailure}`
              : outcome
                ? `${outcome.kind === 'failed' ? 'last build failed: ' : ''}${outcomeText(outcome)}`
                : `re-embedding takes over ${INLINE_REEMBED_TIMEOUT_MS / 1000} s; continuing in the background${lastFailure}`;
            note = `semantic index is stale for ${stale} changed or removed file(s) (${why}); results may miss recent edits. Fix: call code_search again in a moment, or prebuild with \`npm run index:build -- ${root}\` in the toolbox's packages/core.\n\n`;
          }
        }
      }

      const results = semanticSearch({ index, selection, queryEmbedding, k });
      const skipped = skippedNote(index);
      if (skipped) note += `${skipped}\n\n`;
      if (results.length === 0) {
        return textAnswer(
          `${note}semantic index holds no chunks for the current files; results below are text matches.`
        );
      }
      const text = results
        .map(
          (r) =>
            `File: ${r.path} (Lines ${r.startLine}-${r.endLine})\nScore: ${r.score.toFixed(3)}\n${r.text}`
        )
        .join('\n\n---\n\n');
      return answer(note + text);
    } catch (e) {
      if (ranOutOfTime(signal))
        return ok(cutShort('code_search', NO_RESULT_YET));
      return indexFailure('code_search', e);
    }
  }

  /**
   * Starts (or joins) the project's background build when there is no index.
   * Returns the note for a text-match answer while it runs, or null when the
   * build already finished and the index can be searched.
   */
  private async startBuildNote(input: {
    selection: Selection;
    signal: AbortSignal;
    stopping?: AbortSignal;
  }): Promise<string | null> {
    const { selection, signal, stopping } = input;
    const lastFailure = lastFailureText(selection.root);
    const ticket = requestBuild({ selection, signal: stopping });
    void track(ticket.done);
    const holder = await untilAborted(ticket.started, signal);
    const suffix = 'results below are text matches.';
    if (holder) {
      return `semantic index is being built by another process (pid ${holder.heldByPid ?? 'unknown'}, lock ${holder.lockFile})${lastFailure}; ${suffix}`;
    }
    if (runningBuild(selection.root) === ticket) {
      const { done, total } = ticket.progress;
      return `semantic index is being built (${done} of ${total} files)${lastFailure}; ${suffix}`;
    }
    const outcome = await ticket.done;
    return outcome.kind === 'built'
      ? null
      : `semantic index could not be built: ${outcomeText(outcome)}; ${suffix}`;
  }

  /**
   * Fetches a precise slice of code from a specific file.
   * Used as a follow-up to code_search to expand context around a matched chunk,
   * completely replacing the need for agents to 'cat' entire files.
   */
  async handleReadRegion(args: Record<string, any>) {
    const parsed = readRegionArgs.safeParse(args);
    if (!parsed.success)
      return indexFailure(
        'read_region',
        new Error(z.prettifyError(parsed.error))
      );
    const { path: filePath, startLine, endLine } = parsed.data;
    try {
      // Same project and file selection as code_search, whose result paths
      // this tool takes: relative to the project, not ignored or opted out,
      // not .git, .env* (templates aside) or key files.
      const project = await this.project(true);
      const target = await resolveReadTarget({ root: project.root, filePath });
      const skill = await skillSourceRefusal({
        file: target.full,
        project: project.root,
        install: this.toolboxRoot(),
      });
      if (skill)
        throw new PathRefusedError(
          `refused ${target.rel}: it is ${skill}. Load a skill with get_skills.`
        );
      const content = await fs.readFile(target.full, 'utf8');
      const lines = content.split('\n');

      const slice = lines.slice(startLine - 1, endLine).join('\n');
      const text = `${projectLines(project)}\nFile: ${target.rel} (Lines ${startLine}-${endLine})\n\n${slice}`;

      return {
        content: [{ type: 'text', text }],
        isError: false,
      };
    } catch (e) {
      return indexFailure('read_region', e);
    }
  }

  /**
   * Modifies a file by looking for specific sections of text and replacing them with new text.
   * This is much faster and cheaper for the AI because it doesn't have to rewrite the entire file.
   * Note:: This is handled by the agent under the hood;
   * To use this, you provide instructions in this format:
   * <<<<<<< SEARCH
   * [the exact lines of code that currently exist in the file]
   * =======
   * [the new lines of code you want to put in their place]
   * >>>>>>> REPLACE
   *
   * Before making any changes, this function checks to make sure you aren't trying to edit
   * sensitive files (like authentication or infrastructure files). If you are, it will stop
   * and require a human to manually approve the changes.
   *
   * @param args - The information needed to make the change. It must include the "path" (which file to edit) and the "patch" (the search and replace instructions).
   * @returns The result of the operation, telling the system if it succeeded or explaining what went wrong.
   */
  async handleApplyPatch(args: Record<string, any>) {
    const parsed = applyPatchArgs.safeParse(args);
    if (!parsed.success)
      return indexFailure(
        'apply_patch',
        new Error(z.prettifyError(parsed.error))
      );
    const { path: filePath, patch } = parsed.data;
    try {
      // Inside the project after following links, not .git, .env* or
      // .tls-index, not a symbolic link. Hooks match the real path relative
      // to the project, so a linked alias cannot slip past a guard. A folder
      // git does not cover is still patched (the folder itself is the root).
      const project = await this.project(false);
      const targetDir = project.root;
      const target = await resolveWriteTarget({ root: targetDir, filePath });
      const fullPath = target.full;
      const relativePath = target.rel;

      // 1. Guard check for protected paths: the project's guards, and when
      // the project is a sub-folder of a repository, the repository's too,
      // each matched against the path relative to its own folder. When git
      // could not run, the repository is the nearest folder above with .git.
      const guardFolders = [targetDir];
      const repoTop =
        project.top ??
        (project.note ? await nearestRepoFolder(targetDir) : null);
      if (repoTop && repoTop !== targetDir) guardFolders.push(repoTop);
      const noted = project.note ? { note: project.note } : {};
      const checks: { guard: PathGuard; rel: string }[] = [];
      const warnings: string[] = [];
      for (const folder of guardFolders) {
        const loaded = await loadGuards(folder);
        warnings.push(...loaded.warnings);
        const rel = path.relative(folder, fullPath);
        checks.push(...loaded.guards.map((guard) => ({ guard, rel })));
      }
      const warned = warnings.length > 0 ? { warnings } : {};

      for (const { guard, rel } of checks) {
        for (const pattern of guard.condition.diffContains) {
          // Node's glob matcher: `**/` also matches zero directories, so
          // `**/auth/**` guards a root-level `auth/` too.
          if (path.matchesGlob(rel, pattern)) {
            if (
              guard.action === 'require-human-approve' ||
              guard.action === 'block'
            ) {
              return {
                isError: false,
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(
                      {
                        refused: true,
                        reason: guard.message,
                        escalateTo: 'human',
                        guardId: guard.id,
                        project: targetDir,
                        ...noted,
                        ...warned,
                      },
                      null,
                      2
                    ),
                  },
                ],
              };
            }
          }
        }
      }

      // 2. Read existing file or handle new file
      let content = '';
      let exists = false;
      try {
        content = await fs.readFile(fullPath, 'utf8');
        exists = true;
      } catch (e: any) {
        if (e.code !== 'ENOENT') throw e;
      }

      // 3. Parse and apply patch blocks
      const blockRegex =
        /<<<<<<< SEARCH\r?\n([\s\S]*?)(?:\r?\n)?=======\r?\n([\s\S]*?)(?:\r?\n)?>>>>>>> REPLACE/g;
      let match;
      let newContent = content;
      let matches = 0;

      while ((match = blockRegex.exec(patch)) !== null) {
        matches++;
        let search = match[1];
        const replace = match[2];

        if (!exists && search === '') {
          newContent = replace + (replace ? '\n' : '');
          continue;
        }

        // Exact match check
        let exactMatches = newContent.split(search).length - 1;

        // Fallback for newline mismatch just in case
        if (exactMatches !== 1) {
          const searchLF = search.replace(/\r\n/g, '\n');
          exactMatches = newContent.split(searchLF).length - 1;
          if (exactMatches === 1) {
            search = searchLF;
          }
        }

        if (exactMatches !== 1) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: 'PatchFailed',
                  message: `SEARCH block matched ${exactMatches} times. It must match exactly once.`,
                  block: search,
                  project: targetDir,
                  ...noted,
                  ...warned,
                }),
              },
            ],
          };
        }

        // A function: in a string, `$&` and `$$` would not stay as written.
        newContent = newContent.replace(search, () => replace);
      }

      if (matches === 0) {
        return {
          isError: true,
          content: [
            { type: 'text', text: 'No SEARCH/REPLACE blocks found in patch.' },
          ],
        };
      }

      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, newContent, 'utf8');

      return {
        content: [
          {
            type: 'text',
            text: [
              projectLines(project),
              ...warnings.map((w) => `warning: ${w}`),
              `Successfully applied patch to ${relativePath}`,
            ].join('\n'),
          },
        ],
        isError: false,
      };
    } catch (e: any) {
      if (e instanceof CodeIndexError) return indexFailure('apply_patch', e);
      return {
        isError: true,
        content: [
          { type: 'text', text: `Failed to apply patch: ${e.message}` },
        ],
      };
    }
  }
}
