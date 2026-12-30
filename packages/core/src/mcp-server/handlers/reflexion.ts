import { randomUUID } from 'crypto';
import { z } from 'zod';
import {
  resumeReflexion,
  runReflexion,
  type ReflexionResult,
  type StepEvent,
} from '../../lib/ai/reflexion/engine.js';
import {
  assertCostLimitUsable,
  unknownCostNote,
  estimatedCostNote,
} from '../../lib/ai/reflexion/pricing.js';
import {
  allSessionsNote,
  limitFlag,
  limitReachedText,
  toolBudget,
} from '../../lib/ai/reflexion/limits.js';
import { buildIdeHandoffPrompt } from '../../lib/ai/reflexion/prompts.js';
import { runnerFromEnv } from '../../lib/ai/reflexion/providers-env.js';
import {
  AnswersSchema,
  type ReflexionStateV2,
} from '../../lib/ai/reflexion/schema.js';
import { FileStateStore } from '../../lib/ai/reflexion/state-store.js';
import {
  assessTask,
  enforceTier,
  TierSchema,
} from '../../lib/ai/tier-policy.js';
import { reflexionStepTelemetry } from '../../lib/ai/reflexion/step-telemetry.js';
import { mcpEventClient } from '../event-client.js';
import { track } from '../in-progress.js';
import {
  ANSWER_WITHIN_MS,
  anySignal,
  type ToolCall,
  watchTime,
} from '../tool-call.js';
import { withoutNulls } from './without-nulls.js';

const runArgs = z.object({
  runId: z.string().min(1),
  stateDir: z.string().optional(),
});
const resumeArgs = runArgs.extend({ answers: z.unknown() });
const loopArgs = z.object({
  brief: z.string().trim().min(1),
  stack: z.string().optional(),
  maxRevisions: z.number().int().min(0).optional(),
  passThreshold: z.number().min(0).max(10).optional(),
  // An empty mode is how some clients leave the field out.
  mode: z.enum(['auto', 'interview', '']).optional(),
  // Checked below by LoopTierSchema and toolBudget, whose errors say what to do.
  tier: z.unknown().optional(),
  budget: z.unknown().optional(),
  sizeScore: z.number().min(0).max(10).optional(),
  riskSignals: z.array(z.string()).optional(),
  projectName: z.string().optional(),
  intentPhase: z.string().optional(),
});
/** Arguments of the wrong shape: which one, and why. Nothing was started or read. */
const refused = (error: z.ZodError) => ({
  content: [{ type: 'text', text: `Error: ${z.prettifyError(error)}` }],
  isError: true,
});

/** The tiers reflexion_loop runs. The subscription tiers run in the editor, with no API keys. */
const LoopTierSchema = TierSchema.extract(['byo', 'local']).optional();

/** Why reflexion_loop does not run this tier, with what to do instead. */
function tierRefusal(tier: unknown): string {
  if (tier === 'sub-pro' || tier === 'sub-max') {
    return `Error: the ${tier} tier runs in your editor on your subscription, with no API keys, so this tool does not run it. Load the skill reflexion-loop-${tier} with get_skills and follow it instead.`;
  }
  return `Error: tier must be "byo" or "local". It is ${JSON.stringify(tier)}.`;
}

/** What reflexion_resume takes: the run id is its own argument, and a directive needs no decisions. */
const ResumeAnswersSchema = AnswersSchema.extend({
  runId: AnswersSchema.shape.runId.optional(),
  decisions: AnswersSchema.shape.decisions.default([]),
});

/** An engine step in a few words, for a progress message. */
const stepText = (e: StepEvent) =>
  'revision' in e ? `${e.phase}, revision ${e.revision}` : e.phase;

/** A failure after the call was answered: only the saved state can tell it. */
async function saveFailure(input: {
  stateStore: FileStateStore;
  runId: string;
  error: unknown;
}): Promise<void> {
  const { stateStore, runId, error } = input;
  console.error('[MCP] Background reflexion run failed:', error);
  try {
    const state = await stateStore.load(runId);
    if (!state) return;
    await stateStore.save({
      ...state,
      phase: 'STOPPED(error)',
      stopReason: 'error',
    });
  } catch (e) {
    console.error('[MCP] The failed run could not be saved:', e);
  }
}

/** The end of a finished run and its final plan, from the saved state alone. */
function finishedText(state: ReflexionStateV2): string {
  const { stopReason, plan, critiques } = state;
  if (stopReason === 'passed' || stopReason === 'user-approve') {
    const score = critiques[critiques.length - 1]?.score ?? 0;
    return `\nRun is finished: ${stopReason}.\n\nIDE Prompt:\n${buildIdeHandoffPrompt(state.brief, plan, score)}`;
  }
  const ended = `\nRun stopped without passing (${stopReason}).`;
  const goOn =
    stopReason === 'error'
      ? ' A step failed. reflexion_resume with answers { "decisions": [] } goes on from there.'
      : '';
  if (!plan) return `${ended}${goOn} It has no plan.`;
  return `${ended}${goOn} Its last plan is below and is not approved. Only when the user accepts it as it is, record that with reflexion_resume and answers { "directive": "approve" }.\n\nPlan:\n${plan}`;
}

export class ReflexionHandlers {
  /** The runs at work in this server, by state folder and run id. */
  private running = new Set<string>();

  /**
   * Runs `session` as the only one that writes this run's state, until it
   * ends: in the background too, after its call was answered.
   */
  private startSession<T>(
    run: { stateStore: FileStateStore; runId: string },
    session: () => Promise<T>
  ): Promise<T> {
    const key = JSON.stringify([run.stateStore.dir, run.runId]);
    if (this.running.has(key)) {
      throw new Error(
        `Run ${run.runId} is still running, so it cannot be resumed now. Follow it with reflexion_status, and resume it when it has stopped or waits for answers.`
      );
    }
    this.running.add(key);
    return track(session().finally(() => this.running.delete(key)));
  }

  /**
   * Logic for the 'reflexion_loop' tool (✨ special feature).
   *
   * This runs inside an IDE agent that CAN change code: the agent takes the
   * returned plan/prompt and implements it. Keys and models come from the local
   * environment only. Each step is sent to the metrics server over HTTP with
   * the agent token, like every other skill.
   */

  /**
   * Waits for several model calls. A cancelled call stops them and leaves the
   * run at its last saved step, ready to be resumed. A client that takes
   * progress gets it at each step; one that does not gets an answer within
   * ANSWER_WITHIN_MS, and a longer session goes on in the background.
   */
  async handleReflexionResume(args: Record<string, any>, call: ToolCall = {}) {
    const parsed = resumeArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
    try {
      const { runId, stateDir } = parsed.data;
      const given = ResumeAnswersSchema.safeParse(parsed.data.answers);
      if (!given.success) {
        const [issue] = given.error.issues;
        throw new Error(
          `answers must be an object such as { "decisions": [{ "id": "q1", "answer": "yes" }] } or { "directive": "approve" }. ${issue.path.join('.') || 'answers'}: ${issue.message}`
        );
      }
      // The call's run id wins over one in the answers.
      const answers = { ...given.data, runId };

      const outDir = stateDir || '.reflexion-out';
      const stateStore = new FileStateStore(outDir);

      const state = await stateStore.load(runId);
      if (!state) {
        throw new Error('Run state not found in ' + outDir);
      }

      // A run saved before the tier was kept is a byo run.
      const tier = state.tier ?? 'byo';
      const signal = anySignal(call.signal, call.stopping);
      const runner = runnerFromEnv({ tier, signal });
      const cfg = {
        brief: state.brief,
        maxRevisions: state.params.maxRevisions,
        passThreshold: state.params.passThreshold,
        mode: 'interview' as const,
        stateStore,
        tier,
      };

      let revisionCounter = state.revision;
      let step = 'starting';
      const onStep = (e: StepEvent) => {
        step = stepText(e);
        call.progress?.(step);
        if ('revision' in e) revisionCounter = e.revision;
        // The run was started by a tool call (reflexion_resume), never a prompt.
        void mcpEventClient.send({
          mcpMethod: 'tools/call',
          params: reflexionStepTelemetry({
            event: e,
            loopRunId: runId,
            revision: revisionCounter,
            passThreshold: state.params.passThreshold,
            intentPhase: state.intentPhase,
            criticDegraded: runner.wasDegraded(),
            projectName: state.projectName,
          }),
        });
      };

      let inBackground = false;
      const session = this.startSession(
        { stateStore, runId: state.runId },
        async () => {
          try {
            return await resumeReflexion(runner, state, answers, cfg, onStep);
          } catch (error) {
            if (inBackground && !signal.aborted)
              await saveFailure({ stateStore, runId, error });
            throw error;
          }
        }
      );
      let endWatch = () => {};
      const outOfTime = new Promise<null>((resolve) => {
        endWatch = watchTime({
          call,
          message: () => `still running: ${step}`,
          onLimit: () => {
            inBackground = true;
            resolve(null);
          },
        });
      });
      const result: ReflexionResult | null = await Promise.race([
        session,
        outOfTime,
      ]).finally(endWatch);
      if (!result) {
        const where = JSON.stringify({ runId, ...(stateDir && { stateDir }) });
        return {
          content: [
            {
              type: 'text',
              text: `Run ID: ${runId}\nStatus: still running after ${ANSWER_WITHIN_MS / 1000} s, so it goes on in the background.\n\nCall reflexion_status with ${where} to follow it. It gives the questions or the final plan when the run has them.`,
            },
          ],
        };
      }

      // The plan of a run whose revisions ran out is given too, as not approved.
      const notPassed =
        result.stopReason === 'max-revisions'
          ? await stateStore.load(runId)
          : null;
      const finalPass =
        result.stopReason === 'passed' || result.stopReason === 'user-approve';
      // A session that stopped before its first call has no verdict of its own.
      const verdict = result.limitReachedBefore
        ? limitReachedText(result.limitReachedBefore, 'tool')
        : `Verdict: ${result.verdict}`;

      return {
        content: [
          {
            type: 'text',
            text:
              `Run ID: ${result.runId}\n` +
              `${verdict}\n` +
              (result.interview?.questions.length
                ? '\nQuestions waiting:\n' +
                  JSON.stringify(result.interview.questions, null, 2) +
                  '\n'
                : '') +
              (finalPass ? '\nIDE Prompt:\n' + result.idePrompt : '') +
              (notPassed ? finishedText(notPassed) : ''),
          },
        ],
      };
    } catch (e: any) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  }

  async handleReflexionStatus(args: Record<string, any>) {
    const parsed = runArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
    try {
      const { runId, stateDir } = parsed.data;

      const outDir = stateDir || '.reflexion-out';
      const stateStore = new FileStateStore(outDir);
      const state = await stateStore.load(runId);

      if (!state) {
        return {
          content: [
            { type: 'text', text: `Run ID ${runId} not found in ${outDir}.` },
          ],
          isError: true,
        };
      }

      let extra = '';
      if (state.phase === 'AWAITING_ANSWERS') {
        extra =
          '\nRun is parked for interview. Use reflexion_resume with answers to proceed.\nQuestions:\n' +
          JSON.stringify(state.interview?.questions, null, 2);
      } else if (
        state.phase === 'APPROVED' ||
        state.phase.startsWith('STOPPED')
      ) {
        extra = finishedText(state);
      }

      const notes = [
        allSessionsNote(state.usage),
        unknownCostNote(state.usage),
      ];
      notes.push(estimatedCostNote(state.usage));
      const costNote = notes.filter(Boolean).join('\n');
      const score =
        state.critiques.length > 0
          ? state.critiques[state.critiques.length - 1].score
          : 'N/A';

      return {
        content: [
          {
            type: 'text',
            text: `Run ID: ${state.runId}\nPhase: ${state.phase}\nRevision: ${state.revision}\nLast Score: ${score}${costNote ? `\n${costNote}` : ''}${extra}`,
          },
        ],
      };
    } catch (e: any) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  }

  /**
   * Starts a run and answers at once. Cancelling the call does not stop the
   * run; only the server stopping does.
   */
  async handleReflexionLoop(args: Record<string, any>, call: ToolCall = {}) {
    const parsed = loopArgs.safeParse(withoutNulls(args));
    if (!parsed.success) return refused(parsed.error);
    const given = parsed.data;
    const { brief } = given;
    const maxRevisions = given.maxRevisions ?? 3;
    const passThreshold = given.passThreshold ?? 8;
    const stack = given.stack ?? '';
    const mode = given.mode || 'interview';
    const tierArg = LoopTierSchema.safeParse(given.tier);
    if (!tierArg.success) {
      const text = tierRefusal(given.tier);
      return { content: [{ type: 'text', text }], isError: true };
    }
    const tier = tierArg.data;
    // A limit that cannot be read is an error, before any call or save.
    let budget: ReturnType<typeof toolBudget>;
    try {
      const asked = toolBudget(given.budget);
      const wallClock = process.env.REFLEXION_MAX_WALLCLOCK_MS?.trim();
      budget =
        tier === 'local'
          ? {
              maxTotalTokens: asked.maxTotalTokens,
              maxWallClockMs: limitFlag(
                'REFLEXION_MAX_WALLCLOCK_MS',
                wallClock || undefined
              ),
            }
          : asked;
    } catch (e) {
      const text = `Error: ${(e as Error).message}`;
      return { content: [{ type: 'text', text }], isError: true };
    }

    if (tier && tier !== 'byo') {
      const sizeScore = given.sizeScore ?? 0;
      const riskSignals = given.riskSignals ?? [];
      const assessment = assessTask({ sizeScore, riskSignals });
      const enforcement = enforceTier(tier, assessment);

      if (!enforcement.allowed) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  refused: true,
                  reason: enforcement.reason,
                  escalateTo: enforcement.escalateTo,
                },
                null,
                2
              ),
            },
          ],
          isError: false,
        };
      }
    }

    try {
      const { stopping } = call;
      const runner = runnerFromEnv({ tier: tier ?? 'byo', signal: stopping });
      // Checked here too: the run below is not awaited, so its error is not returned.
      assertCostLimitUsable({ ...budget, costLimitFrom: 'tool' }, runner);
      const projectName = given.projectName;
      const stateStore = new FileStateStore('.reflexion-out');
      // The run id keys stored state and resume/status lookups, so it must be unguessable.
      const runId = `run-${Date.now()}-${randomUUID()}`;

      const initialState = {
        version: 2 as const,
        runId,
        brief,
        phase: 'INIT',
        plan: '',
        critiques: [],
        revision: 0,
        params: {
          passThreshold,
          maxRevisions,
          maxStructuralRepairs: 1,
          focus: [],
        },
        usage: { totalTokens: 0, costUsd: 0, perPhase: [] },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        criticDegraded: false,
        intentPhase: given.intentPhase,
        // Kept in the state file, so reflexion_resume sends its events for this project too.
        projectName,
        // Kept so reflexion_resume builds the runner under the same tier.
        tier,
      };

      await stateStore.save(initialState);

      // Fire and forget
      let revisionCounter = 0;
      void this.startSession({ stateStore, runId }, () =>
        runReflexion(
          runner,
          {
            brief,
            stack,
            maxRevisions,
            passThreshold,
            mode,
            budget,
            stateStore,
            tier,
          },
          (e) => {
            if ('revision' in e) revisionCounter = e.revision;
            // The run was started by a tool call (reflexion_loop), never a prompt.
            void mcpEventClient.send({
              mcpMethod: 'tools/call',
              params: reflexionStepTelemetry({
                event: e,
                loopRunId: runId,
                revision: revisionCounter,
                passThreshold,
                intentPhase: initialState.intentPhase,
                criticDegraded: runner.wasDegraded(),
                projectName: initialState.projectName,
              }),
            });
          },
          initialState
        ).catch(async (error) => {
          if (!stopping?.aborted)
            await saveFailure({ stateStore, runId, error });
        })
      );

      return {
        content: [
          {
            type: 'text',
            text: `Reflexion Loop started asynchronously.\nRun ID: ${runId}\nStatus: running\n\nUse the reflexion_status tool with this Run ID to poll for completion.`,
          },
        ],
      };
    } catch (e: any) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  }
}
