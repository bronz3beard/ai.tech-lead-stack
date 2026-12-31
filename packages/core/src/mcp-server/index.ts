#!/usr/bin/env node

/**
 * CRITICAL: Full stdout protection for MCP stdio transport.
 *
 * dotenv v17+ and other dependencies call process.stdout.write() directly,
 * bypassing console.log overrides. This intercept redirects ALL writes to
 * stderr before the MCP transport is connected, so no dependency advertisement
 * or log can corrupt the JSON-RPC stream.
 *
 * Once server.connect() is called, the MCP SDK takes ownership of stdout and
 * this intercept is no longer needed.
 */
let mcpTransportConnected = false;

const _originalStdoutWrite = process.stdout.write.bind(process.stdout);

process.stdout.write = (
  chunk: string | Uint8Array,
  encodingOrCallback?: BufferEncoding | ((err?: Error | null) => void),
  callback?: (err?: Error | null) => void
): boolean => {
  if (!mcpTransportConnected) {
    // Redirect to stderr — don't let anything pollute stdout before MCP connects
    process.stderr.write(chunk as string | Uint8Array);
    const cb =
      typeof encodingOrCallback === 'function' ? encodingOrCallback : callback;
    if (cb) cb();
    return true;
  }
  if (typeof encodingOrCallback === 'function') {
    return _originalStdoutWrite(chunk, encodingOrCallback);
  }
  return _originalStdoutWrite(
    chunk,
    encodingOrCallback as BufferEncoding,
    callback
  );
};

// Also redirect console.log in case anything uses it
console.log = (...args: any[]) => {
  console.error(...args);
};

/**
 * Tech-Lead Stack MCP Server
 *
 * Refactored to follow SOLID principles (SRP, OCP, DIP).
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  type CallToolRequest,
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './config.js';
import { repoRoot, settingsError } from './config.js';

import { addPack } from '../install/add-pack.mjs';
import { refreshInstalledSurfaces } from '../install/refresh.mjs';
import { packageVersion } from '../install/version.mjs';
import {
  handleAddPack,
  OPTIONAL_PACKS,
  SERVER_INSTRUCTIONS,
} from './handlers/packs.js';
import { copyOldKnowledgeItems } from '../lib/ki/ki-copy.js';
import { DEFAULT_LIST_LIMIT, KiService, MAX_LIST_LIMIT } from 'knowledge-items';
import { AlignmentService } from '../lib/skills/alignment-service.js';
import { FileSystemService } from '../lib/skills/fs-service.js';
import { setUsageEditor } from '../lib/usage-log.js';
import { loadSkills } from '../lib/skills/skill-pack.js';
import { Handlers } from './handlers.js';
import { serveMode } from './serve-mode.js';
import { startUpdateCheck } from './update-notice.js';
import { lastGoodRoots } from './client-roots.js';
import { agentRepoRoot } from './git-context.js';
import { finishWork, track } from './in-progress.js';
import { setClientRoots, setMcpClient, Telemetry } from './telemetry.js';
import { type ToolCall, toolCall } from './tool-call.js';

// Initialize Services
const telemetry = new Telemetry();
const fsService = new FileSystemService(repoRoot);
// Alignment is recorded in the agent's project, found at each call: the one
// folder the editor names, or the folder the server started in when it names
// none; with several it is refused. Never the toolbox (repoRoot): every project
// linked to it would share the record.
const alignmentService = new AlignmentService(
  async () => {
    const roots = await clientRoots();
    return roots.length === 0 ? process.cwd() : agentRepoRoot(roots);
  },
  { toolbox: repoRoot }
);
const kiService = new KiService();
const handlers = new Handlers(
  fsService,
  telemetry,
  alignmentService,
  kiService
);

if (settingsError) {
  console.error(settingsError);
  process.exit(1);
}

// Resolve caller's project root once at startup (after dotenv has loaded)
// fsService.findProjectRoot skips the tech-lead-stack itself, returning null when cwd IS the server.
fsService
  .findProjectRoot(process.cwd())
  .then((clientRoot) => {
    fsService.setClientProjectRoot(clientRoot);
    if (clientRoot) {
      console.error(`[MCP] Resolved client project root: ${clientRoot}`);
    } else {
      console.error(
        '[MCP] Running as standalone server - local skill lookup disabled.'
      );
    }
  })
  .catch(() => {
    // Non-fatal: server continues with only repo skills
    console.error(
      '[MCP] Client project root discovery failed - using repo skills only.'
    );
  });

// The real package version (a hard-coded one here drifted behind releases).
const serverVersion = await packageVersion();
// TLS_SERVE=prompts: a prompts-only entry beside a gateway that serves the tools.
const serveTools = serveMode(process.env.TLS_SERVE) === 'all';

const server = new Server(
  {
    name: 'tech-lead-stack',
    version: serverVersion,
  },
  {
    capabilities: serveTools
      ? { tools: { listChanged: true }, prompts: { listChanged: true } }
      : { prompts: {} },
    ...(serveTools ? { instructions: SERVER_INSTRUCTIONS } : {}),
  }
);

/** Aborted once, when the server stops (shutDown). */
const stopping = new AbortController();

// The editor (or gateway) on the other end, recorded with each usage event.
server.oninitialized = () => {
  const client = server.getClientVersion();
  if (client) setMcpClient(client);
  setUsageEditor(client?.name);
};

/**
 * The project folders the editor names (MCP roots). Empty when the editor has
 * no roots; when it doesn't answer in time, the last answer from the past
 * minute (client-roots.ts), else empty. A prompt, which carries no project
 * argument, uses the first (the skill handler otherwise falls back to the
 * folder the server runs in); telemetry reads the branch only from a single one.
 */
const clientRoots = lastGoodRoots(async () => {
  if (!server.getClientCapabilities()?.roots) return [];
  try {
    const { roots } = await server.listRoots(undefined, { timeout: 2000 });
    return roots
      .filter((r) => r.uri.startsWith('file://'))
      .map((r) => path.resolve(fileURLToPath(r.uri)));
  } catch {
    return null; // no answer: the last good one stands in for a while
  }
});
setClientRoots(clientRoots);
handlers.setClientRoots(clientRoots);

/**
 * Asks the person in their editor (MCP elicitation, form mode) for `ask-user`
 * guards and before a knowledge item becomes `human-approved`. Null when the
 * editor does not show questions: the call is then refused.
 * The person may take a while to read the agent's reason, so the wait is long.
 * Cancelling the agent's call withdraws the question.
 */
handlers.setAskUser(async (params, signal) => {
  if (!server.getClientCapabilities()?.elicitation) return null;
  return server.elicitInput(params, { timeout: 10 * 60 * 1000, signal });
});

/**
 * Handlers: Prompts (skills the user picks from the slash menu)
 */
server.setRequestHandler(ListPromptsRequestSchema, async () =>
  handlers.handleListPrompts()
);

server.setRequestHandler(GetPromptRequestSchema, async (request) => {
  const client = server.getClientVersion();
  const projectRoot = (await clientRoots())[0];
  return track(
    handlers.handleGetPrompt({
      name: request.params.name,
      context: request.params.arguments?.context,
      client: client?.name,
      projectRoot,
    })
  );
});

/**
 * Allows the system to see a complete list of all the specialized workflows and skills available in the Tech-Lead Stack.
 * This is always the first step used to understand what capabilities the system has access to.
 */
const LIST_SKILLS_TOOL: Tool = {
  name: 'list_skills',
  description:
    'MANDATORY START: Lists ALL available Tech-Lead Stack architecture skills and workflows.',
  inputSchema: { type: 'object', properties: {} },
};

/**
 * Allows the system to read the instructions for one or more specific skills.
 * This teaches the system exactly how to perform a specialized task or workflow.
 */
const GET_SKILLS_TOOL: Tool = {
  name: 'get_skills',
  description: 'Reads the content of one or more skill markdown files.',
  inputSchema: {
    type: 'object',
    properties: {
      skillName: { type: 'string' },
      mode: {
        type: 'string',
        description: "'auto' | 'interview' (default 'interview')",
      },
      budget: {
        type: 'object',
        properties: {
          maxCostUsd: { type: 'number' },
          maxTotalTokens: { type: 'number' },
        },
      },
      projectName: { type: 'string' },
      model: { type: 'string' },
      agent: { type: 'string' },
      loopRunId: {
        type: 'string',
        description: 'Optional: ID of the loop run for tracking.',
      },
      teamRole: {
        type: 'string',
        description: 'Optional: Role of the team executing the skill.',
      },
      actorType: {
        type: 'string',
        description:
          'Optional: Type of actor (AGENT or USER). Omitted means AGENT: deploy- and scale-phase skills then run only after the user approves them in their editor. Pass USER only when a person started this call.',
      },
      reason: {
        type: 'string',
        description:
          'Required when you start a deploy- or scale-phase skill on your own (actorType not USER): why it needs to run now, in detail. The user reads it and approves, denies or answers.',
      },
      autonomy: {
        type: 'string',
        description: 'Optional: Autonomy level (AUTONOMOUS or DIRECTED).',
      },
      sessionId: {
        type: 'string',
        description:
          'Optional: one id you generate per workflow run and reuse on every call in that run, so analytics can group them.',
      },
      story: {
        type: 'string',
        description:
          'Direct user story input for standalone execution (materializes a spec).',
      },
      slice: {
        type: 'string',
        description:
          'Direct vertical slice input for standalone execution (materializes a slice-set).',
      },
    },
    required: ['skillName', 'projectName', 'model', 'agent'],
  },
};

/**
 * A critical safety and setup check. This tool ensures that the AI is following the project's rules
 * and has loaded the necessary instructions before it starts making any changes.
 */
const VERIFY_MISSION_ALIGNMENT_TOOL: Tool = {
  name: 'verify_mission_alignment',
  description:
    'MANDATORY PRE-FLIGHT: Validates that the agent is aligned with the operational boundaries and has initialized the required mission skills.',
  inputSchema: {
    type: 'object',
    properties: {
      agent: { type: 'string', description: 'Name of the agent' },
      projectName: {
        type: 'string',
        description: 'Name of the current project',
      },
    },
    required: ['agent', 'projectName'],
  },
};

/**
 * Allows the system to view a list of all saved "Knowledge Items" (KIs).
 * Knowledge Items are pieces of saved context, like project decisions or architecture notes,
 * helping the AI remember past work and important project details.
 */
const LIST_KI_TOOL: Tool = {
  name: 'list_knowledge_items',
  description: `Lists the knowledge items in the store (KI_HOME, default ~/.knowledge-items), ${DEFAULT_LIST_LIMIT} at a time; the result says when there are more.`,
  inputSchema: {
    type: 'object',
    properties: {
      projectName: {
        type: 'string',
        description: 'Optional: Filter by project name',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_LIST_LIMIT,
        description: `Optional: the most items to return (default ${DEFAULT_LIST_LIMIT})`,
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'Optional: items to pass over first, for the next page',
      },
    },
  },
};

/**
 * Allows the system to read the full contents of a specific Knowledge Item.
 * This helps the AI retrieve detailed, historical context about a specific topic or decision.
 */
const READ_KI_TOOL: Tool = {
  name: 'read_knowledge_item',
  description: 'Reads a specific Knowledge Item and its artifacts.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'The slug of the knowledge item to read',
      },
    },
    required: ['slug'],
  },
};

/**
 * Allows the system to save important new information as a Knowledge Item.
 * Whenever the AI learns something crucial or makes a key architectural decision,
 * it uses this tool to document it so it can be remembered later.
 */
const CREATE_KI_TOOL: Tool = {
  name: 'create_knowledge_item',
  description:
    'Creates or updates a knowledge item in the store (KI_HOME). The only way to add one: never write its files by hand.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description:
          'Unique slug: lowercase letters, digits and hyphens (e.g. auth-migration-insights)',
      },
      summary: {
        type: 'string',
        description: 'Concise summary of the knowledge',
      },
      artifacts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['name', 'content'],
        },
      },
      projectName: {
        type: 'string',
        description:
          "Optional tag: the project it is about. Defaults to the editor's project folder.",
      },
      references: { type: 'array', items: { type: 'string' } },
      tags: { type: 'array', items: { type: 'string' } },
    },
    required: ['slug', 'summary', 'artifacts'],
  },
};

/**
 * Allows the system to change the approval status of a Knowledge Item (e.g., from 'draft' to 'human-approved').
 * This is used to mark when a human has reviewed and signed off on important documentation: the person is asked first.
 */
const APPROVE_KI_TOOL: Tool = {
  name: 'approve_knowledge_item',
  description:
    'Sets the approval state of a Knowledge Item. For human-approved, the user is asked in their editor.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: {
        type: 'string',
        description: 'The slug of the knowledge item to approve',
      },
      status: {
        type: 'string',
        enum: ['draft', 'human-approved', 'rejected'],
        description: 'The new approval status',
      },
      by: {
        type: 'string',
        description: 'Optional: Identifier for who approved/rejected it',
      },
    },
    required: ['slug', 'status'],
  },
};

/**
 * Allows the system to figure out the correct sequence of steps (the pipeline) needed to accomplish a task.
 * Based on what the user wants to do, this tool determines exactly which skills should be used and in what order.
 */
const PLAN_PIPELINE_TOOL: Tool = {
  name: 'plan_pipeline',
  description: 'Returns the ordered phase->skill chain for a task.',
  inputSchema: {
    type: 'object',
    properties: {
      intent: { type: 'string', description: 'The task intent' },
      targets: {
        type: 'array',
        items: { type: 'string' },
        description: 'Target platforms or environments',
      },
      domain: { type: 'string', description: 'Domain context' },
    },
    required: ['intent'],
  },
};

/**
 * Closes one aristotle-maieutic-engine session held in an editor. Without it an
 * editor session leaves only "the skill was loaded"; with it the metrics also
 * show how the session ended and whether the replies kept the skill's rules.
 */
const RECORD_INQUIRY_OUTCOME_TOOL: Tool = {
  name: 'record_inquiry_outcome',
  description:
    "Records how an aristotle-maieutic-engine session ended: the user's own verdict, plus a rule check of the replies you send. Call it once, at the end of the session. Stores counts only, never the conversation text.",
  inputSchema: {
    type: 'object',
    properties: {
      projectName: {
        type: 'string',
        description: 'Name of the current project',
      },
      model: {
        type: 'string',
        description:
          'The model id you are running as, exactly as your client names it (e.g. claude-sonnet-5-5, qwen4:35b-a3b)',
      },
      agent: { type: 'string', description: 'Name of the agent or editor' },
      outcome: {
        type: 'string',
        enum: ['discovered', 'told', 'unresolved'],
        description:
          "The user's own verdict, in their words mapped to one of: discovered (worked it out themselves), told (needed the direct answer), unresolved (no answer reached). Ask; do not guess.",
      },
      userTurns: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Optional. The user messages of this session, oldest first. Needed with "replies".',
      },
      replies: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Optional. Your replies of this session as you sent them, oldest first, one per user message. They are checked against the skill rules and then dropped.',
      },
      verifiedUrls: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Optional. Links a search or fetch tool returned to you in this session; any other link in a reply counts as written from memory.',
      },
      sessionId: {
        type: 'string',
        description: 'Optional id grouping this session with its skill load',
      },
    },
    required: ['projectName', 'model', 'agent', 'outcome'],
  },
};

/**
 * Triggers a powerful self-correction loop where two different AI models work together.
 * One AI creates a plan, and the other AI grades and critiques it. They bounce the plan back
 * and forth until it meets a high quality standard.
 */
const REFLEXION_LOOP_TOOL: Tool = {
  name: 'reflexion_loop',
  description:
    '✨ SPECIAL FEATURE: Self-correcting plan loop. Gemini drafts an implementation plan, Claude grades it 0-10 against the Four Pillars and returns one fix, repeat until it passes or caps. Requires GEMINI_API_KEY + ANTHROPIC_API_KEY.',
  inputSchema: {
    type: 'object',
    properties: {
      brief: {
        type: 'string',
        description: 'The feature brief / ticket to turn into a plan.',
      },
      stack: {
        type: 'string',
        description:
          'Optional Phase-0 stack context (e.g. package.json contents) for diagnosis-first planning.',
      },
      maxRevisions: {
        type: 'number',
        description: 'Hard cap on rewrites (default 3).',
      },
      passThreshold: {
        type: 'number',
        description: 'Critic score 0-10 needed to pass early (default 8).',
      },
      tier: {
        type: 'string',
        enum: ['byo', 'local'],
        description:
          'Optional. "byo" (the default): your own API keys. "local": a model on your own computer (LOCAL_MODEL_ENDPOINT and LOCAL_MODEL_NAME), with a time and token budget. The subscription tiers run in your editor: load the skill reflexion-loop-sub-pro or reflexion-loop-sub-max with get_skills.',
      },
      budget: {
        type: 'object',
        description:
          'Optional limits of the run, each a number above 0. Any other key is refused.',
        properties: {
          maxCostUsd: { type: 'number' },
          maxTotalTokens: { type: 'integer' },
          maxWallClockMs: { type: 'integer' },
        },
        additionalProperties: false,
      },
      projectName: {
        type: 'string',
        description: 'Optional project name, for usage analytics.',
      },
      agent: {
        type: 'string',
        description: 'Optional calling agent name, for usage analytics.',
      },
      sizeScore: {
        type: 'number',
        description: '0-10 score for task size',
      },
      riskSignals: {
        type: 'array',
        items: { type: 'string' },
        description: 'Risk signals identified in the brief',
      },
    },
    required: ['brief'],
  },
};

/**
 * Allows the system to pick up and continue a self-correction loop that was paused.
 * This is useful if the system was waiting for human input or was temporarily stopped.
 */
const REFLEXION_RESUME_TOOL: Tool = {
  name: 'reflexion_resume',
  description:
    'Resumes a parked Reflexion Loop. It can take minutes: when the answer says the run is still running, follow it with reflexion_status.',
  inputSchema: {
    type: 'object',
    properties: {
      runId: { type: 'string' },
      stateDir: { type: 'string' },
      answers: { type: 'object' },
    },
    required: ['runId', 'answers'],
  },
};

/**
 * Allows the system to check in on a self-correction loop that is running in the background,
 * retrieving its current progress and state.
 */
const REFLEXION_STATUS_TOOL: Tool = {
  name: 'reflexion_status',
  description:
    'Checks the status of an asynchronous Reflexion Loop run, and gives the final plan of a finished one.',
  inputSchema: {
    type: 'object',
    properties: {
      runId: { type: 'string' },
      stateDir: {
        type: 'string',
        description:
          'Optional: Directory where state is stored (defaults to .reflexion-out)',
      },
    },
    required: ['runId'],
  },
};

/**
 * Allows the system to view a high-level map of all the files in the codebase
 * and see the main components (like functions and classes) inside each file.
 * This is useful for quickly understanding the overall architecture of the project.
 */
const REPO_MAP_TOOL: Tool = {
  name: 'repo_map',
  description:
    'Retrieves a compact map of the repository files and top-level symbol signatures.',
  inputSchema: {
    type: 'object',
    properties: {
      tokenBudget: {
        type: 'number',
        description: 'Optional budget to trim the map size.',
      },
    },
  },
};

/**
 * The repository's stack, deterministic and from file names only: skills call
 * it in Phase 0 instead of guessing the stack from manifests.
 */
const DISCOVER_STACK_TOOL: Tool = {
  name: 'discover_stack',
  description:
    "The repository's languages, file counts and manifests, from file names only. Use it instead of guessing the stack.",
  inputSchema: {
    type: 'object',
    properties: {
      root: {
        type: 'string',
        description: 'Folder to scan (default: the client project).',
      },
    },
  },
};

/**
 * Allows the system to search through the entire codebase using natural language.
 * Instead of looking for exact words, it understands the meaning of the search query
 * and finds the most relevant pieces of code.
 */
const CODE_SEARCH_TOOL: Tool = {
  name: 'code_search',
  description:
    'Semantic search across the repository code using local embeddings.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'The search query or keyword.' },
      k: {
        type: 'number',
        description: 'Optional number of top results to return (default 5).',
      },
    },
    required: ['query'],
  },
};

/**
 * Allows the system to look at a specific, targeted section of a file (by providing start and end line numbers).
 * This prevents the system from having to read massive files all at once when it only needs to see a small part.
 */
const READ_REGION_TOOL: Tool = {
  name: 'read_region',
  description: 'Reads a specific line range from a file.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Relative path to the file.' },
      startLine: { type: 'number', description: '1-indexed starting line.' },
      endLine: { type: 'number', description: '1-indexed ending line.' },
    },
    required: ['path', 'startLine', 'endLine'],
  },
};

/**
 * Allows the system to edit a file by looking for a specific chunk of existing code and replacing it with new code.
 * This is significantly faster and more reliable than rewriting the entire file from scratch just to make a small change.
 */
const APPLY_PATCH_TOOL: Tool = {
  name: 'apply_patch',
  description:
    'Applies minimal SEARCH/REPLACE blocks to a file instead of rewriting it completely.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Relative path to the file.' },
      patch: { type: 'string', description: 'The SEARCH/REPLACE blocks.' },
    },
    required: ['path', 'patch'],
  },
};

const ADD_PACK_TOOL: Tool = {
  name: 'add_pack',
  description:
    'Turns on an optional skill pack when the user asks for it: hr (recruiting), pm (product managers) or design (design and UI). Its skills then show in the command menu.',
  inputSchema: {
    type: 'object',
    properties: { pack: { type: 'string', enum: [...OPTIONAL_PACKS] } },
    required: ['pack'],
  },
};

/**
 * Handlers: Tool Listing
 */
if (serveTools)
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: [
        LIST_SKILLS_TOOL,
        GET_SKILLS_TOOL,
        VERIFY_MISSION_ALIGNMENT_TOOL,
        LIST_KI_TOOL,
        READ_KI_TOOL,
        CREATE_KI_TOOL,
        APPROVE_KI_TOOL,
        PLAN_PIPELINE_TOOL,
        RECORD_INQUIRY_OUTCOME_TOOL,
        REFLEXION_LOOP_TOOL,
        REFLEXION_RESUME_TOOL,
        REFLEXION_STATUS_TOOL,
        REPO_MAP_TOOL,
        DISCOVER_STACK_TOOL,
        CODE_SEARCH_TOOL,
        READ_REGION_TOOL,
        APPLY_PATCH_TOOL,
        ADD_PACK_TOOL,
      ],
    };
  });

/**
 * Handlers: Tool Execution
 */
if (serveTools) {
  const runTool = async (request: CallToolRequest, call: ToolCall) => {
    const { name, arguments: args } = request.params;

    const hookCheck = await handlers.evaluateHooks(
      name,
      args || {},
      call.signal
    );
    if (!hookCheck.allowed && hookCheck.refusalPayload) {
      return hookCheck.refusalPayload;
    }

    if (name === 'list_skills') {
      const listed = await handlers.handleListSkills();
      const notice = await updates?.take();
      if (!notice) return listed;
      return {
        ...listed,
        content: [...listed.content, { type: 'text', text: notice.trim() }],
      };
    }

    if (name === 'add_pack') {
      return await handleAddPack(args, {
        addPack: (pack) => addPack(pack),
        onChanged: () => server.sendPromptListChanged(),
      });
    }

    if (name === 'get_skills') {
      return await handlers.handleGetSkill(name, args || {}, hookCheck);
    }

    // The old name of get_skills. For one release it answers with an error
    // that names the new one, so an old command file learns it; then delete.
    if (name === 'get_skill') {
      return {
        content: [
          {
            type: 'text',
            text: 'get_skill was renamed: call get_skills with the same arguments.',
          },
        ],
        isError: true,
      };
    }

    if (name === 'verify_mission_alignment') {
      return await handlers.handleVerifyMissionAlignment(args || {});
    }

    if (name === 'list_knowledge_items') {
      return await handlers.handleListKnowledgeItems(args || {});
    }

    if (name === 'read_knowledge_item') {
      return await handlers.handleReadKnowledgeItem(args || {});
    }

    if (name === 'create_knowledge_item') {
      return await handlers.handleCreateKnowledgeItem(args || {});
    }

    if (name === 'approve_knowledge_item') {
      return await handlers.handleApproveKnowledgeItem(args || {}, call);
    }

    if (name === 'plan_pipeline') {
      return await handlers.handlePlanPipeline(args || {});
    }

    if (name === 'record_inquiry_outcome') {
      return await handlers.handleRecordInquiryOutcome(args || {});
    }

    if (name === 'reflexion_loop') {
      return await handlers.handleReflexionLoop(args || {}, call);
    }

    if (name === 'reflexion_resume') {
      return await handlers.handleReflexionResume(args || {}, call);
    }

    if (name === 'reflexion_status') {
      return await handlers.handleReflexionStatus(args || {});
    }

    if (name === 'repo_map') {
      return await handlers.handleRepoMap(args || {}, call);
    }

    if (name === 'discover_stack') {
      return await handlers.handleDiscoverStack(args || {}, call);
    }

    if (name === 'code_search') {
      return await handlers.handleCodeSearch(args || {}, call);
    }

    if (name === 'read_region') {
      return await handlers.handleReadRegion(args || {});
    }

    if (name === 'apply_patch') {
      return await handlers.handleApplyPatch(args || {});
    }

    throw new Error(`Unknown tool: ${name}`);
  };
  server.setRequestHandler(CallToolRequestSchema, (request, extra) =>
    track(runTool(request, toolCall(extra, stopping.signal)))
  );
}

/**
 * Server Lifecycle
 */

/**
 * How long running work may take to end after the server is told to stop. A
 * client may send SIGTERM 2 s after it closes the input.
 */
const FINISH_WITHIN_MS = 1000;

/**
 * Stops running calls, background runs and index builds, and exits. What they
 * save is safe to cut off (temp file and rename), except a patch: that is why
 * it waits a moment. A usage event on its way to disk is waited for too, but not
 * its sending: an event on disk is sent later.
 */
async function shutDown() {
  if (stopping.signal.aborted) return;
  stopping.abort(new Error('the server stopped'));
  // Aborts the running calls and withdraws open questions.
  await server.close().catch(() => undefined);
  await finishWork(FINISH_WITHIN_MS);
  process.exit(0);
}

/** Set once the server runs; the first `list_skills` answer carries its line. */
let updates: ReturnType<typeof startUpdateCheck> | undefined;

async function runServer() {
  // The SDK's transport does not react when the client closes the input.
  process.stdin.once('end', shutDown).once('close', shutDown);
  process.once('SIGTERM', shutDown);
  server.onclose = shutDown;
  // A skill pack that does not match its hash stops the start, with one line.
  await loadSkills(fsService.getRepoRoot());
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Release stdout back to MCP SDK — intercept no longer needed
  mcpTransportConnected = true;
  console.error(
    `Tech-Lead Stack MCP Server running on stdio (${serveTools ? 'tools and prompts' : 'prompts only'})`
  );
  // A prompts-only process sits beside one that serves the tools; that one
  // refreshes the editor files.
  if (!serveTools) return;
  updates = startUpdateCheck({
    url: process.env.TLS_UPDATE_URL,
    version: serverVersion,
  });
  // Bring the editor files the user installed (/tls:* commands, Cursor and
  // Continue copies) up to this release. After connect, so requests are
  // answered meanwhile; it never throws and logs to stderr only.
  setImmediate(() => {
    void track(
      refreshInstalledSurfaces({ root: repoRoot, version: serverVersion })
    ).catch((error: unknown) =>
      console.error(
        '[tls] editor file refresh failed:',
        error instanceof Error ? error.message : String(error)
      )
    );
    // Knowledge items written before the store existed move into it. Async,
    // never blocks a request; logs to stderr only.
    void track(copyOldKnowledgeItems()).catch((error: unknown) =>
      console.error(
        '[tls] knowledge item copy failed:',
        error instanceof Error ? error.message : String(error)
      )
    );
  });
}

runServer().catch((error: unknown) => {
  const errorMessage = error instanceof Error ? error.message : String(error);
  console.error('Fatal error running MCP server:', errorMessage);
  process.exit(1);
});
