import * as fs from 'fs/promises';
import * as path from 'path';
import { KiError, KiService } from 'knowledge-items';
import type { McpMethod } from '../../lib/ingest-event.js';
import {
  readInstalledPacks,
  takeUpgradeNote,
} from '../../lib/install-record.js';
import { packEnum } from '../../lib/skills/frontmatter-schema.js';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { parseFrontmatter } from '../../lib/skills/safe-matter.js';
import { isSkillTrace } from '../../lib/trace-utils.js';
import { recordUsage, type SkillUse } from '../../lib/usage-log.js';
import { repoName } from '../git-context.js';
import { Telemetry } from '../telemetry.js';
import {
  badArguments,
  readGetSkillArgs,
  type TextToolResult,
} from './get-skill-args.js';

/** The note an upgrade left for the user, added to one answer and no more. */
async function upgradeSuffix(): Promise<string> {
  const note = await takeUpgradeNote();
  return note ? `\n\n${note}` : '';
}

/**
 * One row of `.ai/agent-surfaces.json`. `name` is the workflow launcher name a
 * caller is likely to type; `fetchName` is the on-disk filename `readSkill()`
 * resolves by. The two diverge for every launcher whose file name differs from
 * the skill it invokes (vertical-slice -> vertical-slice-decomposer).
 */
export type SurfaceEntry = {
  name: string;
  fetchName: string;
  skill: string;
  cost: string;
  costTokens: number;
  modes: string[];
  /** The install group (`developer`, `design`, `pm`, `hr`). */
  pack: string;
  audience?: string[];
  description?: string;
  workflowPath?: string;
  ideEligible?: boolean;
  /** The `/` menu heading and line (R-4); see lib/skills/menu-line.ts. */
  category?: string | null;
  summary?: string | null;
  surface?: 'public' | 'internal';
};

/**
 * How a skill load reached the server, set by the server itself and never by
 * tool arguments: a prompt the user picked, and the project the client named.
 */
export type SkillLoadVia = {
  mcpMethod?: McpMethod;
  projectRoot?: string;
  /** What the guards judged: loaded as it is, never read from disk again. */
  found?: FoundSkill;
  /** What `warn` guards say, shown above the skill. */
  warnings?: string[];
  /** Save the request's shared story/slice once, after this skill is ready. */
  saveSharedContext?: boolean;
  /** Cancel the load when the caller cancels the tool call. */
  signal?: AbortSignal;
};

/** A skill's text, and the name it is filed under. */
export type FoundSkill = {
  resolvedName: string;
  /** `fromToolbox`: the toolbox ships it; otherwise it is the project's own. */
  skill: { content: string; fromToolbox: boolean } | null;
};

export class SkillHandlers {
  /**
   * Memoised read of the generated surface index. The index is CI drift-gated,
   * so it is authoritative - but it is optional at runtime: a client project
   * without it must still get today's behaviour rather than an error.
   */
  private surfaceIndex: Promise<SurfaceEntry[] | null> | null = null;

  constructor(
    private fsService: FileSystemService,
    private telemetry: Telemetry,
    private kiService: KiService,
    /** The folders the editor names; [] when it names none. */
    private clientRoots: () => Promise<string[]> = async () => []
  ) {}

  loadSurfaceIndex(): Promise<SurfaceEntry[] | null> {
    this.surfaceIndex ??= (async () => {
      // Everything below is inside the try: an unresolvable repo root is just
      // another reason the index is unavailable, not a reason to fail the call.
      try {
        const file = path.join(
          this.fsService.getRepoRoot(),
          '.ai',
          'agent-surfaces.json'
        );
        const parsed = JSON.parse(await fs.readFile(file, 'utf-8'));
        if (!Array.isArray(parsed?.entries)) {
          throw new Error('missing "entries" array');
        }
        return parsed.entries as SurfaceEntry[];
      } catch (err) {
        console.error(
          `[SkillHandlers] Could not read .ai/agent-surfaces.json (${err instanceof Error ? err.message : String(err)}). ` +
            'Falling back to direct filename resolution; workflow launcher names will not resolve.'
        );
        return null;
      }
    })();
    return this.surfaceIndex;
  }

  /**
   * Logic for the 'list_skills' tool.
   */
  async handleListSkills() {
    // Prefer the surface index: a raw directory scan advertises workflow
    // launcher file names, which get_skills cannot fetch. The index knows the
    // fetchable name for each, so nothing listed here is unfetchable.
    const index = await this.loadSurfaceIndex();
    if (index) {
      // Only the packs installed on this computer are listed; get_skills
      // still loads any skill by name.
      const packs: string[] = await readInstalledPacks();
      const listed = index
        .filter(
          (e) =>
            !isSkillTrace(undefined, e.fetchName) &&
            packs.includes(e.pack) &&
            e.surface !== 'internal'
        )
        .map((e) => {
          const modes =
            e.modes?.length > 0 ? ` [modes: ${e.modes.join(', ')}]` : '';
          const alias = e.name !== e.fetchName ? `  (also: ${e.name})` : '';
          const about = [
            e.category,
            `${e.pack} pack`,
            e.audience?.length ? `for ${e.audience.join(', ')}` : null,
            e.summary,
          ].filter(Boolean);
          return `- ${e.fetchName}${modes} [cost: ~${e.costTokens} tokens]${alias} · ${about.join(' · ')}`;
        })
        .sort();
      const missing = packEnum.options
        .filter((pack) => !packs.includes(pack))
        .map((pack, i) => `\`${i === 0 ? 'init ' : ''}--${pack}\``);
      const more =
        missing.length > 0 ? `\nMore in packs: ${missing.join(' / ')}` : '';

      return {
        content: [
          {
            type: 'text',
            text: `Available skills (packs: ${packs.join(', ')}):\n${listed.join('\n')}${more}${await upgradeSuffix()}`,
          },
        ],
        isError: false,
      };
    }

    const searchDirs = this.fsService.getSearchDirs();

    const allSkills = new Set<string>();

    await Promise.all(
      searchDirs.map(async (dir) => {
        try {
          const files = await fs.readdir(dir);
          files
            .filter((file) => file.endsWith('.md'))
            .forEach((file) => allSkills.add(path.basename(file, '.md')));
        } catch {
          /* skip directory if missing */
        }
      })
    );

    const skillFiles = Array.from(allSkills)
      .filter(
        (skill) => !isSkillTrace(undefined, skill) && !skill.startsWith('pm-')
      )
      .sort();

    const formattedSkills = await Promise.all(
      skillFiles.map(async (s) => {
        const skill = await this.fsService.readSkill(s);
        if (skill) {
          let data: Record<string, unknown> | undefined;
          try {
            data = parseFrontmatter(skill.content).data;
          } catch {
            // Still listed: loading the skill says what is wrong with it.
          }
          // Without the generated index, frontmatter is the only visibility
          // signal available. Internal support skills stay loadable by name,
          // but are not advertised as a general-purpose skill choice.
          if (data?.surface === 'internal' || data?.internal === true) {
            return null;
          }
          const modes = data?.modes;
          if (Array.isArray(modes) && modes.length > 0) {
            return `- ${s} [modes: ${modes.join(', ')}]`;
          }
        }
        return `- ${s}`;
      })
    );
    const visibleSkills = formattedSkills.filter(
      (entry): entry is string => entry !== null
    );

    return {
      content: [
        {
          type: 'text',
          text: `Available skills:\n${visibleSkills.join('\n')}${await upgradeSuffix()}`,
        },
      ],
      isError: false,
    };
  }

  /**
   * The skill a name loads, and the name it is filed under. The approval guard
   * asks here too, so it judges the skill that is really loaded.
   */
  async findSkill(name: string): Promise<FoundSkill> {
    // Literal filename first - the common case, and the only one that needs no
    // index. Only a miss consults the surface index, so an alias can never
    // shadow a real file of the same name.
    const own = await this.fsService.readSkill(name);
    if (own) return { skill: own, resolvedName: name };

    const entry = (await this.loadSurfaceIndex())?.find((e) => e.name === name);
    if (entry && entry.fetchName !== name) {
      const aliased = await this.fsService.readSkill(entry.fetchName);
      if (aliased) return { skill: aliased, resolvedName: entry.fetchName };
    }

    // Last, a maintainer skill by its exact name (a toolbox clone only), so it
    // can never shadow a shipped skill or a launcher name.
    const skill = await this.fsService.readMaintainerSkill(name);
    return { skill, resolvedName: name };
  }

  /**
   * Logic for the 'get_skills' tool.
   */
  async handleGetSkill(
    name: string,
    args: Record<string, unknown>,
    via: SkillLoadVia = {}
  ): Promise<TextToolResult> {
    const started = Date.now();
    // Not awaited: the local usage log (off by default) never delays the reply.
    const logUse = (use: Pick<SkillUse, 'skill' | 'outcome' | 'project'>) =>
      void recordUsage({
        ...use,
        method: via.mcpMethod ?? 'tools/call',
        durationMs: Date.now() - started,
      });
    const read = readGetSkillArgs(args);
    if (read.error !== undefined) return badArguments(read.error);
    if (via.signal?.aborted) throw via.signal.reason;
    const safeSkillName = read.file;
    const given = read.data;
    const { projectName, model, agent } = given;

    const { skill, resolvedName } =
      via.found ?? (await this.findSkill(safeSkillName));
    if (via.signal?.aborted) throw via.signal.reason;
    const resolutionNotice =
      resolvedName === safeSkillName
        ? ''
        : `[resolved] ${safeSkillName} -> ${resolvedName} (workflow launcher name)\n`;
    const guardWarnings = (via.warnings ?? [])
      .map((warning) => `[guard warning] ${warning}\n`)
      .join('');

    if (skill) {
      const { content: rawContent } = skill;
      let actualProjectName = projectName;

      const isTrustedProjectName =
        !!actualProjectName &&
        actualProjectName.toLowerCase() !== 'unknown' &&
        actualProjectName !== '.' &&
        !actualProjectName.includes('tech-lead-stack');

      if (!isTrustedProjectName) {
        // Attempt to resolve the caller's project root. findProjectRoot skips the
        // tech-lead-stack itself, so null means we are the server - use a safe fallback.
        const projectRoot =
          via.projectRoot ??
          (await this.clientRoots())[0] ??
          (await this.fsService.findProjectRoot(process.cwd()));
        if (projectRoot) {
          // The repository's name, so a worktree counts for its project.
          const folderName = async () =>
            (await repoName(projectRoot)) ?? path.basename(projectRoot);
          try {
            const packagePath = path.join(projectRoot, 'package.json');
            const pkg = JSON.parse(await fs.readFile(packagePath, 'utf-8'));
            actualProjectName =
              pkg.name && !pkg.name.includes('tech-lead-stack')
                ? pkg.name
                : await folderName();
          } catch {
            actualProjectName = await folderName();
          }
        } else {
          // No package.json names the project: work on the toolbox itself, or
          // a repository in another language.
          actualProjectName =
            (await repoName(process.cwd())) ?? 'unknown-project';
        }
      }

      // Items are optional: a store that refuses the save (a bad KI_HOME, a
      // damaged item) skips saving, with one line. Nobody can tell whether the
      // agent or the user wrote the text, so it is saved without an approval.
      // The same text again keeps an approval that a person gave it. This runs
      // inside the analytics callback below, after every loader step succeeds,
      // so a failed load does not persist the request's shared context.
      const saveContext = async () => {
        try {
          if (via.saveSharedContext !== false && given.story) {
            await this.kiService.upsertKnowledgeItem({
              slug: 'feature-spec',
              summary: 'Direct user story input',
              projectName: actualProjectName,
              artifacts: [{ name: 'spec.md', content: given.story }],
            });
          }

          if (via.saveSharedContext !== false && given.slice) {
            await this.kiService.upsertKnowledgeItem({
              slug: 'atomic-batches',
              summary: 'Direct vertical slice input',
              projectName: actualProjectName,
              artifacts: [{ name: 'slice.md', content: given.slice }],
            });
          }
        } catch (error) {
          if (!(error instanceof KiError)) throw error;
          console.error(
            `[tls] knowledge items: ${error.message} The story or slice was used but not saved as an item.`
          );
        }
      };

      let fileContent = rawContent;
      const graph = await this.fsService.loadGraphForSkill(skill.fromToolbox);
      if (via.signal?.aborted) throw via.signal.reason;
      if (graph && graph.nodes) {
        const node = graph.nodes.find((n: any) => n.name === resolvedName);
        if (node) {
          const requires = graph.edges
            ? graph.edges
                .filter(
                  (e: any) => e.from === resolvedName && e.type === 'requires'
                )
                .map((e: any) => e.to)
            : [];
          const suggests = graph.edges
            ? graph.edges
                .filter(
                  (e: any) => e.from === resolvedName && e.type === 'suggests'
                )
                .map((e: any) => e.to)
            : [];
          const consumes = graph.artifactFlow
            ? graph.artifactFlow
                .filter((f: any) => f.consumedBy?.includes(node.phase))
                .map((f: any) => f.type)
            : [];
          const emits = graph.artifactFlow
            ? graph.artifactFlow
                .filter((f: any) => f.emittedBy?.includes(node.phase))
                .map((f: any) => f.type)
            : [];
          const targets = node.targets || [];

          const footer = `\n\n---\n[GRAPH] phase=${node.phase || 'none'} kind=${node.kind || 'none'} domain=${node.domain || 'none'}\nrequires=[${requires.join(',')}] suggests=[${suggests.join(',')}]\nconsumes=[${consumes.join(',')}] emits=[${emits.join(',')}] targets=[${targets.join(',')}]`;
          fileContent += footer;
        }
      }

      const parsed = parseFrontmatter(rawContent);
      if (Array.isArray(parsed.data?.policies)) {
        let policyText: string;
        try {
          policyText = await this.fsService.resolvePolicies(
            parsed.data.policies
          );
        } catch (error) {
          if (via.signal?.aborted) throw via.signal.reason;
          const reason = error instanceof Error ? error.message : String(error);
          logUse({
            skill: resolvedName,
            outcome: 'not-found',
            project: actualProjectName,
          });
          return badArguments(
            `Skill "${resolvedName}" could not be loaded: ${reason} Ask the project maintainer to add the policy or correct the skill's policies list.`
          );
        }
        if (via.signal?.aborted) throw via.signal.reason;
        if (policyText) {
          fileContent += `\n\n---\n## Injected policies\n${policyText}`;
        }
      }

      const shouldSkipAnalytics = isSkillTrace(undefined, resolvedName);

      let skillCost = 'unknown';
      const metaMatch = rawContent.match(/cost:\s*(.*)/);
      if (metaMatch) skillCost = metaMatch[1].trim();

      const overrides: {
        mcpMethod?: McpMethod;
        claimedUser?: boolean;
        autonomy?: string | null;
        loopRunId?: string | null;
        teamRole?: string | null;
        sessionId?: string;
      } = {};

      // Never from arguments: the actor (the metrics server stamps it; the guards
      // read given.actorType on their own) and loopPhase (only the reflexion
      // engine sets it). A launcher's `actorType: USER` is kept only as a claim
      // the metrics server marks `unverified`: a tool call cannot prove a person started it.
      if (via.mcpMethod) overrides.mcpMethod = via.mcpMethod;
      if (given.actorType === 'USER') overrides.claimedUser = true;
      if (given.autonomy !== undefined) overrides.autonomy = given.autonomy;
      if (given.loopRunId !== undefined) overrides.loopRunId = given.loopRunId;
      if (given.teamRole !== undefined) overrides.teamRole = given.teamRole;
      if (given.sessionId?.trim()) {
        overrides.sessionId = given.sessionId.trim().slice(0, 200);
      }

      if (resolvedName === 'qa-handover-generator') {
        if (overrides.teamRole === undefined) {
          overrides.teamRole = 'qa';
        }
      }

      const servedContent =
        guardWarnings +
        resolutionNotice +
        fileContent +
        (await upgradeSuffix());
      if (via.signal?.aborted) throw via.signal.reason;
      const loadServedContent = async () => {
        await saveContext();
        return servedContent;
      };
      const trackedContent = shouldSkipAnalytics
        ? await loadServedContent()
        : await this.telemetry.withAnalytics(
            resolvedName,
            actualProjectName,
            model,
            agent,
            skillCost,
            loadServedContent,
            {
              ...overrides,
              sourceTokens: Math.ceil(Buffer.byteLength(rawContent) / 4),
            }
          );
      if (!shouldSkipAnalytics)
        logUse({
          skill: resolvedName,
          outcome: 'loaded',
          project: actualProjectName,
        });

      return {
        content: [{ type: 'text', text: trackedContent }],
        isError: false,
      };
    }

    // A known launcher name that still failed to resolve means the index and
    // the files disagree - say which name to try rather than sending the caller
    // back to a list that already contains the one they typed.
    const known = (await this.loadSurfaceIndex())?.find(
      (e) => e.name === safeSkillName
    );
    const hint = known
      ? `"${safeSkillName}" is a workflow launcher name; call get_skills with "${known.fetchName}" instead.`
      : 'Use list_skills to see available skills.';
    // The name is the agent's own text: keep it only when it looks like a
    // skill name, so a sentence, path or token never lands in the log.
    logUse({
      skill: /^[a-z0-9-]{1,64}$/.test(safeSkillName)
        ? safeSkillName
        : '(unknown)',
      outcome: 'not-found',
    });

    return {
      content: [
        {
          type: 'text',
          text: `Error: Skill file "${safeSkillName}" not found. ${hint}`,
        },
      ],
      isError: true,
    };
  }
}
