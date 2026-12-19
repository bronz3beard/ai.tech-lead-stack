import { prisma } from '../../../lib/prisma';
import { StateStore, ReflexionStateV2, ReflexionStateV2Schema } from './schema';

/** Who a new run belongs to, set by the web route from the session; never from the state. */
export interface RunOwner {
  userId: string;
  projectId: string | null;
}

export class DbStateStore implements StateStore {
  /**
   * The row version each run was last read or written at, by run id. Kept here, not on
   * the state: the engine saves a new state object at every step.
   */
  private readonly versions = new Map<string, number>();

  /** `owner` is written when this store creates a run; a store that only resumes needs none. */
  constructor(private readonly owner?: RunOwner) {}

  async load(runId: string): Promise<ReflexionStateV2 | null> {
    const run = await prisma.reflexionRun.findUnique({
      where: { id: runId },
    });
    if (!run || !run.stateJson) return null;

    try {
      const parsed = ReflexionStateV2Schema.parse(run.stateJson);
      this.versions.set(runId, run.version);
      if (run.intentPhase && !parsed.intentPhase) {
        parsed.intentPhase = run.intentPhase;
      }
      return parsed;
    } catch (err) {
      console.error(
        `[DbStateStore] Failed to parse stateJson for runId ${runId}:`,
        err
      );
      return null;
    }
  }

  async save(state: ReflexionStateV2): Promise<void> {
    const latestScore =
      state.critiques[state.critiques.length - 1]?.score || null;

    // Determine status from phase if stopReason is set etc, or map phase to DB status
    let status = 'RUNNING';
    if (state.phase === 'APPROVED') status = 'APPROVED';
    else if (state.phase === 'AWAITING_ANSWERS') status = 'AWAITING_INTERVIEW';
    else if (state.stopReason === 'passed') status = 'PASSED';
    else if (state.stopReason === 'budget-exceeded') status = 'BUDGET_CAP';
    else if (state.stopReason === 'max-revisions') status = 'REVISION_CAP';
    else if (state.stopReason) status = 'STOPPED';

    const currentVersion = this.versions.get(state.runId);

    if (currentVersion === undefined) {
      // First save: create the record
      await prisma.reflexionRun.create({
        data: {
          id: state.runId,
          userId: this.owner?.userId,
          projectId: this.owner?.projectId,
          brief: state.brief,
          status: status,
          stateJson: state as any,
          latestScore: latestScore,
          revision: state.revision,
          version: 0,
          costUsd: state.usage.costUsd,
          intentPhase: state.intentPhase,
        },
      });
      this.versions.set(state.runId, 0);
    } else {
      // Subsequent saves: optimistic update
      const { count } = await prisma.reflexionRun.updateMany({
        where: { id: state.runId, version: currentVersion },
        data: {
          brief: state.brief,
          status: status,
          stateJson: state as any,
          latestScore: latestScore,
          revision: state.revision,
          version: currentVersion + 1,
          costUsd: state.usage.costUsd,
          intentPhase: state.intentPhase,
        },
      });

      if (count === 0) {
        throw new Error(`ReflexionRun ${state.runId} modified concurrently`);
      }
      this.versions.set(state.runId, currentVersion + 1);
    }
  }
}
