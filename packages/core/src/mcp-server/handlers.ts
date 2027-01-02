import { CallToolResult } from '@modelcontextprotocol/sdk/types';
import { KiService } from 'knowledge-items';
import { AlignmentService } from '../lib/skills/alignment-service.js';
import { FileSystemService } from '../lib/skills/fs-service.js';
import { chooseFolder } from '../lib/code-index/project.js';
import { Telemetry } from './telemetry.js';
import type { AskUser } from './ask-user.js';
import type { ToolCall } from './tool-call.js';
import {
  badArguments,
  readGetSkillArgs,
  type TextToolResult,
} from './handlers/get-skill-args.js';

import { AlignmentHandlers } from './handlers/alignment.js';
import { CodebaseHandlers } from './handlers/codebase.js';
import { HookHandlers, type GuardVerdict } from './handlers/hooks.js';
import { InquiryHandlers } from './handlers/inquiry.js';
import { KnowledgeHandlers } from './handlers/knowledge-items.js';
import { PipelineHandlers } from './handlers/pipeline.js';
import { PromptHandlers, type PromptRequest } from './handlers/prompts.js';
import { ReflexionHandlers } from './handlers/reflexion.js';
import { SkillHandlers } from './handlers/skills.js';

/**
 * Handlers manages the execution logic for all MCP tools.
 * Enforces SRP by separating request handling from server configuration.
 * Refactored to delegate to domain-specific handler modules.
 */
export class Handlers {
  private hookHandlers: HookHandlers;
  private skillHandlers: SkillHandlers;
  private knowledgeHandlers: KnowledgeHandlers;
  private alignmentHandlers: AlignmentHandlers;
  private reflexionHandlers: ReflexionHandlers;
  private pipelineHandlers: PipelineHandlers;
  private codebaseHandlers: CodebaseHandlers;
  private inquiryHandlers: InquiryHandlers;
  private promptHandlers: PromptHandlers;
  /** The MCP client's roots (set by index.ts); [] until then. */
  private clientRoots: () => Promise<string[]> = async () => [];

  constructor(
    private fsService: FileSystemService,
    private telemetry: Telemetry,
    private alignmentService: AlignmentService,
    private kiService: KiService
  ) {
    // The project folder of the code tools and the guards: the MCP client's
    // root first (setClientRoots), then INIT_CWD, then the nearest project
    // above the working directory.
    const clientRoots = () => this.clientRoots();
    const ancestorProject = () => this.fsService.findProjectRoot(process.cwd());
    this.hookHandlers = new HookHandlers(
      this.fsService,
      this.kiService,
      undefined,
      (name) => this.skillHandlers.findSkill(name),
      async () => (await chooseFolder({ clientRoots, ancestorProject })).folder
    );
    this.skillHandlers = new SkillHandlers(
      this.fsService,
      this.telemetry,
      this.kiService,
      () => this.clientRoots()
    );
    this.knowledgeHandlers = new KnowledgeHandlers({
      kiService: this.kiService,
      fsService: this.fsService,
      clientRoots: () => this.clientRoots(),
    });
    this.alignmentHandlers = new AlignmentHandlers(this.alignmentService);
    this.reflexionHandlers = new ReflexionHandlers();
    this.pipelineHandlers = new PipelineHandlers(
      this.fsService,
      this.telemetry
    );
    this.codebaseHandlers = new CodebaseHandlers(
      clientRoots,
      ancestorProject,
      () => this.fsService.getRepoRoot()
    );
    this.inquiryHandlers = new InquiryHandlers(this.telemetry);
    this.promptHandlers = new PromptHandlers(
      this.skillHandlers,
      (toolName, args) => this.hookHandlers.evaluateHooks(toolName, args)
    );
  }

  async handleListPrompts() {
    return this.promptHandlers.listPrompts();
  }

  async handleGetPrompt(request: PromptRequest) {
    return this.promptHandlers.getPrompt(request);
  }

  async handleRecordInquiryOutcome(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    return this.inquiryHandlers.handleRecordInquiryOutcome(args);
  }

  async evaluateHooks(
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<GuardVerdict> {
    return this.hookHandlers.evaluateHooks(toolName, args, signal);
  }

  /** How the server asks the person in their editor (set by index.ts). */
  setAskUser(askUser: AskUser) {
    this.hookHandlers.setAskUser(askUser);
    this.knowledgeHandlers.setAskUser(askUser);
  }

  /** The MCP client's roots, which the code tools try first (set by index.ts). */
  setClientRoots(roots: () => Promise<string[]>) {
    this.clientRoots = roots;
  }

  async handleListSkills() {
    return this.skillHandlers.handleListSkills();
  }

  /** `verdict`: evaluateHooks's for this call. What it judged is what loads. */
  async handleGetSkill(
    name: string,
    args: Record<string, unknown>,
    verdict?: GuardVerdict
  ): Promise<TextToolResult> {
    return this.skillHandlers.handleGetSkill(name, args, {
      found: verdict?.found,
      warnings: verdict?.warnings,
    });
  }

  /**
   * Load every requested skill in request order. A guard verdict belongs to one
   * name, and that exact found text is what the loader serves; a refusal or a
   * missing skill does not prevent the other names from being answered.
   */
  async handleGetSkills(
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<TextToolResult> {
    const read = readGetSkillArgs(args);
    if (read.error !== undefined) return badArguments(read.error);

    // The SDK aborts the request when its connection closes. A single skill
    // that already started must finish and record its usage event; a
    // multi-skill call stops before starting another skill.
    const multiple = read.files.length > 1;
    const results: { result: TextToolResult; failed: boolean }[] = [];
    let savedSharedContext = false;
    for (const file of read.files) {
      if (multiple && signal?.aborted) throw signal.reason;
      const perSkillArgs = { ...args, skillName: file };
      let result: TextToolResult;
      let failed = false;
      try {
        const verdict = await this.evaluateHooks(
          'get_skills',
          perSkillArgs,
          signal
        );
        if (multiple && signal?.aborted) throw signal.reason;
        if (!verdict.allowed) {
          result = (verdict.refusalPayload ??
            badArguments(
              `Skill "${file}" was refused by a guard.`
            )) as TextToolResult;
          failed = true;
        } else {
          result = await this.skillHandlers.handleGetSkill(
            'get_skills',
            perSkillArgs,
            {
              found: verdict.found,
              warnings: verdict.warnings,
              saveSharedContext: !savedSharedContext,
              signal: multiple ? signal : undefined,
            }
          );
          failed = result.isError === true;
          if (!failed) savedSharedContext = true;
        }
      } catch (error) {
        if (multiple && signal?.aborted) throw signal.reason;
        result = badArguments(
          `Skill "${file}" could not be loaded: ${error instanceof Error ? error.message : String(error)}`
        );
        failed = true;
      }
      if (multiple && signal?.aborted) throw signal.reason;
      results.push({ result, failed });
    }

    if (results.length === 1) return results[0].result;
    return {
      content: results.flatMap(({ result }) => result.content),
      isError: results.some(({ failed }) => failed),
    };
  }

  async handleVerifyMissionAlignment(args: Record<string, unknown>) {
    return this.alignmentHandlers.handleVerifyMissionAlignment(args);
  }

  async handleListKnowledgeItems(
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    return this.knowledgeHandlers.handleListKnowledgeItems(args);
  }

  async handleApproveKnowledgeItem(
    args: Record<string, unknown>,
    call?: ToolCall
  ): Promise<CallToolResult> {
    return this.knowledgeHandlers.handleApproveKnowledgeItem(args, call);
  }

  async handleReadKnowledgeItem(args: Record<string, unknown>) {
    return this.knowledgeHandlers.handleReadKnowledgeItem(args);
  }

  async handleCreateKnowledgeItem(args: Record<string, unknown>) {
    return this.knowledgeHandlers.handleCreateKnowledgeItem(args);
  }

  async handleReflexionResume(args: Record<string, any>, call?: ToolCall) {
    return this.reflexionHandlers.handleReflexionResume(args, call);
  }

  async handleReflexionStatus(args: Record<string, any>) {
    return this.reflexionHandlers.handleReflexionStatus(args);
  }

  async handlePlanPipeline(args: Record<string, unknown>) {
    return this.pipelineHandlers.handlePlanPipeline(args);
  }

  async handleReflexionLoop(args: Record<string, any>, call?: ToolCall) {
    return this.reflexionHandlers.handleReflexionLoop(args, call);
  }

  async handleRepoMap(args: Record<string, any>, call?: ToolCall) {
    return this.codebaseHandlers.handleRepoMap(args, call);
  }

  /** Delegates discover_stack to CodebaseHandlers. */
  async handleDiscoverStack(args: Record<string, unknown>, call?: ToolCall) {
    return this.codebaseHandlers.handleDiscoverStack(args, call);
  }

  async handleCodeSearch(args: Record<string, any>, call?: ToolCall) {
    return this.codebaseHandlers.handleCodeSearch(args, call);
  }

  async handleReadRegion(args: Record<string, any>) {
    return this.codebaseHandlers.handleReadRegion(args);
  }

  /**
   * Delegates the apply_patch command to CodebaseHandlers.
   * @param args The arguments containing path and patch string.
   */
  async handleApplyPatch(args: Record<string, any>) {
    return this.codebaseHandlers.handleApplyPatch(args);
  }
}
