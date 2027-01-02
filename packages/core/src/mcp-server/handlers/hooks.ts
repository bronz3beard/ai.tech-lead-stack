import * as fs from 'fs/promises';
import * as path from 'path';
import { z } from 'zod';
import { KiError, KiService, type KnowledgeItem } from 'knowledge-items';
import { kindEnum, phaseEnum } from '../../lib/skills/frontmatter-schema.js';
import { FileSystemService } from '../../lib/skills/fs-service.js';
import { parseFrontmatter } from '../../lib/skills/safe-matter.js';
import type { FoundSkill } from './skills.js';
import { badArguments, readGetSkillArgs } from './get-skill-args.js';
import {
  approvalQuestion,
  readApprovalAnswer,
  type AskUser,
} from '../ask-user.js';

const guardFile = z
  .looseObject({
    // `commit` is the phase of scripts/enforce-hooks.mjs.
    appliesToPhase: z
      .array(z.enum([...phaseEnum.options, 'commit']))
      .optional(),
    appliesToKind: z.array(kindEnum).optional(),
    condition: z.looseObject({}).optional(),
    action: z.enum(['ask-user', 'block', 'require-human-approve', 'warn']),
  })
  // A misspelt field, like a misspelt phase, leaves a guard that never applies, and nobody notices.
  // One that looks at changed files alone belongs to scripts/enforce-hooks.mjs.
  .refine(
    (guard) =>
      guard.appliesToPhase ??
      guard.appliesToKind ??
      guard.condition?.diffContains
  );

/**
 * What a skill's text declares about itself; throws when that cannot be read.
 * Blank lines above the frontmatter do not hide it from the agent, who gets the
 * whole text, so they do not hide it here; nor does a key written as `Phase`.
 * With both `phase` and `Phase`, which one counts would be a guess: it throws.
 */
const readFrontmatter = (text: string): Record<string, any> => {
  const data: unknown = parseFrontmatter(text.trimStart()).data ?? {};
  if (typeof data !== 'object' || Array.isArray(data))
    throw new Error('frontmatter without fields');
  const fields = Object.entries(data as object).map(
    ([key, value]) => [key.trim().toLowerCase(), value] as const
  );
  if (new Set(fields.map(([key]) => key)).size < fields.length)
    throw new Error('frontmatter with a field twice');
  return Object.fromEntries(fields);
};

/**
 * A guard folder or file that cannot be used: `file` is its path below `root`,
 * the message names it in full, because more than one folder has guards.
 */
class UnusableGuards extends Error {
  readonly file: string;
  readonly missing: boolean;
  constructor(input: { root: string; file: string; missing?: boolean }) {
    super(`${path.join(input.root, input.file)} cannot be read as a guard`);
    this.file = input.file;
    this.missing = input.missing ?? false;
  }
}

/** What the guards say about a call. */
export type GuardVerdict = {
  allowed: boolean;
  refusalPayload?: any;
  /** The skill they judged; absent for another tool or a refused call. */
  found?: FoundSkill;
  /** What `warn` guards say about an allowed call, for its answer. */
  warnings?: string[];
};

/** A guard's answer to a skill call, returned to the agent as the tool result. */
function refusal(body: Record<string, unknown>) {
  return {
    allowed: false as const,
    refusalPayload: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ refused: true, ...body }, null, 2),
        },
      ],
      isError: false,
    },
  };
}

/**
 * An item's approval label. A human approval its content has outgrown (the
 * package's `approvalStale`) counts as a draft: it is not approved.
 */
const approvalStatus = (ki: KnowledgeItem) =>
  ki.approvalStale ? 'draft' : ki.metadata.approval?.status;

export class HookHandlers {
  constructor(
    private fsService: FileSystemService,
    private kiService: KiService,
    /** Asks the person in their editor; set by the server once it can (index.ts). */
    private askUser: AskUser = async () => null,
    /** The loader's own lookup (SkillHandlers.findSkill): a launcher name such
     * as `changelog` loads a skill filed under another name. */
    private findSkill: (name: string) => Promise<FoundSkill> = async (
      name
    ) => ({ resolvedName: name, skill: null }),
    /** The project folder, by the rule of the code tools (chooseFolder). */
    private projectFolder: () => Promise<string> = async () => process.cwd()
  ) {}

  setAskUser(askUser: AskUser) {
    this.askUser = askUser;
  }

  /**
   * Items are optional: a bad `KI_HOME`, or any other item the store refuses
   * to read (a `KiError`), reads as "no item", with one line.
   */
  private async readOptionalKi(slug: string) {
    try {
      return await this.kiService.readKnowledgeItem(slug);
    } catch (error) {
      if (!(error instanceof KiError)) throw error;
      console.error(
        `[tls] knowledge items: ${error.message} The hook check treats "${slug}" as missing.`
      );
      return null;
    }
  }

  /**
   * The guards in a folder's `.ai/hooks`. One that cannot be used is an error
   * (`UnusableGuards`), never skipped: it may be the one that says no.
   */
  private async readGuards(root: string): Promise<any[]> {
    const folder = '.ai/hooks';
    let files: string[];
    try {
      files = await fs.readdir(path.join(root, folder));
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      // A link to a folder that is gone is no missing folder.
      const isLink = await fs.lstat(path.join(root, folder)).then(
        () => true,
        () => false
      );
      const missing = code === 'ENOENT' && !isLink;
      throw new UnusableGuards({ root, file: folder, missing });
    }
    return Promise.all(
      files
        .filter((name) => name.endsWith('.json'))
        .map(async (name) => {
          const file = `${folder}/${name}`;
          try {
            return guardFile.parse(
              JSON.parse(await fs.readFile(path.join(root, file), 'utf-8'))
            );
          } catch {
            throw new UnusableGuards({ root, file });
          }
        })
    );
  }

  /**
   * The folders whose guards all apply: the project, and the folder the server
   * runs in. One entry when they are the same folder, also through a link.
   */
  private async guardedFolders(): Promise<string[]> {
    const folders = [await this.projectFolder(), process.cwd()];
    const real = await Promise.all(
      folders.map((folder) => fs.realpath(folder).catch(() => folder))
    );
    return [...new Set(real)];
  }

  /**
   * `ask-user` guards: an agent that starts the skill on its own must say why,
   * then the person approves, denies or answers in their editor. Refused when
   * the editor cannot show the question: never run without an answer.
   */
  private async askPerson(input: {
    guard: any;
    skillName: string;
    phase: string;
    reason: unknown;
    signal?: AbortSignal;
  }) {
    const { guard, skillName, phase, reason, signal } = input;
    if (typeof reason !== 'string' || reason.trim() === '') {
      return refusal({
        reason: `Starting "${skillName}" on your own needs the user's approval. Call again with \`reason\`: why this skill needs to run now, in detail, for the user to read.`,
        guardId: guard.id,
      });
    }
    let answer;
    try {
      answer = await this.askUser(
        approvalQuestion({ skillName, phase, reason }),
        signal
      );
    } catch {
      answer = null;
    }
    if (!answer) {
      return refusal({
        reason: `"${skillName}" needs the user's approval, but their editor could not show the question (it does not support MCP elicitation, or a gateway does not pass it on). Ask the user to start the skill themselves.`,
        escalateTo: 'human',
        guardId: guard.id,
      });
    }
    const result = readApprovalAnswer(skillName, answer);
    return result.approved
      ? null
      : refusal({ reason: result.message, guardId: guard.id });
  }

  /**
   * @desc Evaluates hooks/guards for a given skill execution request. An
   * allowed skill comes back as `found`, for the loader to serve that very text:
   * the file can change while the person decides. `signal`: see AskUser.
   */
  async evaluateHooks(
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<GuardVerdict> {
    if (toolName !== 'get_skills') return { allowed: true };
    const read = readGetSkillArgs(args);
    if (read.error !== undefined)
      return { allowed: false, refusalPayload: badArguments(read.error) };
    const given = read.data;
    const found = await this.findSkill(read.file);
    const { resolvedName: safeSkillName, skill } = found;

    // A project's graph speaks for its own skills only: an old copy could drop
    // a toolbox skill, or what it reads, and leave the plan check nothing to do.
    const graph = skill
      ? await this.fsService.loadGraphForSkill(skill.fromToolbox)
      : await this.fsService.loadGraph();
    // The generated graph names nodes by `name`; `id` is kept for older graphs.
    const node = graph?.nodes?.find(
      (n: any) => (n.name ?? n.id) === safeSkillName
    );
    // The skill's own text decides first: the graph lists no HR or PM skill.
    let declared: Record<string, any> = {};
    try {
      if (skill) declared = readFrontmatter(skill.content);
    } catch {
      // The parser's own message quotes the file, so it is not passed on.
      return refusal({
        reason: `"${safeSkillName}" was not started: its frontmatter (the block between the --- lines at the top) cannot be read, so nobody can tell whether it needs the user's approval. Ask the user to correct the skill file.`,
        escalateTo: 'human',
      });
    }
    const phase = declared.phase ?? node?.phase ?? undefined;
    // "Deploy" or [deploy] is no phase we know, but it may well mean one that
    // needs an answer. A skill without any phase is fine: several have none.
    const unknownPhase =
      phase !== undefined && !phaseEnum.safeParse(phase).success;
    const kind = declared.kind ?? node?.kind;

    // Every caller here is an MCP client, so an undeclared actor is an agent
    // (owner's decision, 2026-12-16): only an explicit USER passes
    // `actorTypeNot: USER` guards such as no-ai-approve-deploy.
    const actorType = given.actorType || 'AGENT';

    const guards: any[] = [];
    for (const folder of await this.guardedFolders()) {
      try {
        guards.push(...(await this.readGuards(folder)));
      } catch (error) {
        // Only a folder without guards has none to check.
        if (!(error instanceof UnusableGuards)) throw error;
        if (error.missing) continue;
        return refusal({
          reason: `"${safeSkillName}" was not started: ${error.message}, so this project's rules cannot be checked. Ask the user to correct it.`,
          escalateTo: 'human',
        });
      }
    }
    // The editor picks these folders, so the toolbox's own questions to the
    // person hold in every folder. Its other guards are a project's choice
    // and stay with the project's folder. A person's own start is never asked.
    if (actorType !== 'USER') {
      try {
        const own = await this.readGuards(this.fsService.getRepoRoot());
        guards.push(...own.filter((g) => g.action === 'ask-user'));
      } catch (error) {
        if (!(error instanceof UnusableGuards)) throw error;
        return refusal({
          reason: `The toolbox's own guards (${error.file} in its folder) could not be read, so "${safeSkillName}" was not started. Ask the user to start it themselves, or to install the toolbox again.`,
          escalateTo: 'human',
        });
      }
    }
    // Questions last: the person is not asked about a skill another guard stops.
    guards.sort(
      (a, b) =>
        Number(a.action === 'ask-user') - Number(b.action === 'ask-user')
    );
    // Copies of a guard in more than one folder ask one question, not several.
    const approved = new Set<string>();
    const warnings = new Set<string>();

    for (const guard of guards) {
      let applies = false;
      if (
        guard.appliesToPhase?.includes(phase) ||
        (unknownPhase && guard.action === 'ask-user' && guard.appliesToPhase)
      )
        applies = true;
      if (guard.appliesToKind && guard.appliesToKind.includes(kind))
        applies = true;
      if (!applies) continue;

      const cond = guard.condition || {};
      let triggered = false;

      if (cond.actorTypeNot && actorType !== cond.actorTypeNot) {
        triggered = true;
      }

      if (cond.requireKi) {
        if (
          (cond.requireKi === 'spec' || cond.requireKi === 'feature-spec') &&
          given.story
        ) {
          // satisfied via direct entry
        } else if (
          (cond.requireKi === 'slice-set' ||
            cond.requireKi === 'atomic-batches') &&
          given.slice
        ) {
          // satisfied via direct entry
        } else {
          const ki = await this.readOptionalKi(cond.requireKi);
          if (cond.requireKiStatus) {
            if (!ki || approvalStatus(ki) !== cond.requireKiStatus) {
              triggered = true;
            }
          } else if (!ki) {
            triggered = true;
          }
        }
      }

      if (cond.consumesApprovedKi) {
        // Only the graph says which items a skill reads, so a skill outside it
        // reads none.
        const consumes =
          node && graph.artifactFlow
            ? graph.artifactFlow
                .filter((f: any) => f.consumedBy?.includes(phase))
                .map((f: any) => f.type)
            : [];
        for (const type of consumes) {
          if ((type === 'spec' || type === 'feature-spec') && given.story)
            continue;
          if (
            (type === 'slice-set' || type === 'atomic-batches') &&
            given.slice
          )
            continue;

          const ki = await this.readOptionalKi(type);
          if (ki && approvalStatus(ki) !== 'human-approved') {
            triggered = true;
            break;
          }
        }
      }

      if (triggered) {
        if (guard.action === 'ask-user') {
          // Two guards without an `id` are not copies of each other.
          if (guard.id && approved.has(guard.id)) continue;
          const refused = await this.askPerson({
            guard,
            skillName: safeSkillName,
            phase: unknownPhase ? 'unknown' : phase,
            reason: given.reason,
            signal,
          });
          if (refused) return refused;
          approved.add(guard.id);
        } else if (
          guard.action === 'block' ||
          guard.action === 'require-human-approve'
        ) {
          return refusal({
            reason: guard.message,
            escalateTo: 'human',
            guardId: guard.id,
          });
        } else {
          warnings.add(`${guard.message} (Guard: ${guard.id})`);
        }
      }
    }
    return {
      allowed: true,
      found,
      ...(warnings.size > 0 && { warnings: [...warnings] }),
    };
  }
}
