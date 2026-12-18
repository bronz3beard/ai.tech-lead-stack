import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { getProjectAccessFilter } from '@/lib/access';
import { authOptions } from '@/lib/auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { resumeReflexion } from '@zenithfoundry/tech-lead-stack/ai/reflexion/engine';
import { reflexionStepTelemetry } from '@zenithfoundry/tech-lead-stack/ai/reflexion/step-telemetry';
import { telemetryService } from '@zenithfoundry/tech-lead-stack/telemetry-service';
import { runnerFromUser } from '@zenithfoundry/tech-lead-stack/ai/reflexion/providers-user';
import { DbStateStore } from '@zenithfoundry/tech-lead-stack/ai/reflexion/db-state-store';
import { AnswersSchema } from '@zenithfoundry/tech-lead-stack/ai/reflexion/schema';

export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parseResult = AnswersSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json({ error: 'Invalid answers payload', details: parseResult.error }, { status: 400 });
    }
    const answers = parseResult.data;

    const run = await prisma.reflexionRun.findUnique({
      where: { id: answers.runId },
    });

    if (!run) {
      return NextResponse.json({ error: 'Run not found' }, { status: 404 });
    }

    if (run.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const stateStore = new DbStateStore();
    const state = await stateStore.load(run.id);

    if (!state) {
      return NextResponse.json({ error: 'Failed to load run state' }, { status: 500 });
    }

    // The project the run started in, while the user can still access it: its model
    // routing applies, and the step events count in that project.
    const project = run.projectId
      ? await prisma.project.findFirst({
          where: {
            AND: [{ id: run.projectId }, getProjectAccessFilter(session.user)],
          },
        })
      : null;

    const runner = runnerFromUser(user, project);

    let revisionCounter = state.revision;
    // Waited for before the response, so the host does not cut the writes off.
    const telemetryWrites: Promise<unknown>[] = [];
    const result = await resumeReflexion(
      runner,
      state,
      answers,
      {
        brief: state.brief,
        maxRevisions: state.params.maxRevisions,
        passThreshold: state.params.passThreshold,
        mode: 'interview',
        stateStore,
      },
      (e) => {
        if ('revision' in e) revisionCounter = e.revision;
        telemetryWrites.push(
          telemetryService
            .recordEvent(
              reflexionStepTelemetry({
                event: e,
                loopRunId: run.id,
                revision: revisionCounter,
                intentPhase: state.intentPhase,
                criticDegraded: runner.wasDegraded(),
                projectName: project?.name,
                userEmail: user.email ?? undefined,
              })
            )
            .catch(() => {})
        );
      }
    ).finally(() => Promise.all(telemetryWrites));

    if (result.interview && result.interview.questions.length > 0) {
      return NextResponse.json({
        runId: run.id,
        status: 'AWAITING_INTERVIEW',
        interview: result.interview,
        scores: result.scores,
        verdict: result.verdict
      });
    }

    return NextResponse.json({ mode: 'advisory', ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Resume failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
