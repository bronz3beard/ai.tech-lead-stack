import { ARISTOTLE_SKILL_NAME } from '@zenithfoundry/tech-lead-stack/aristotle/outcome';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import {
  locationOfProvider,
  summarizeByLocation,
  summarizeEditorInquiries,
  summarizeJudgeAgreement,
  summarizeSessions,
  type AristotleMetrics,
  type EditorMetrics,
  type JudgeAgreement,
  type ModelLocation,
} from './session-metrics';

/** Newest rows read per request; the report says when a list was capped. */
const METRICS_ROW_LIMIT = 1000;

export interface AristotleMetricsReport {
  scope: 'own' | 'all-users';
  /** True when only the newest 1000 web sessions were read. */
  capped: boolean;
  /** Web page sessions, every model. */
  metrics: AristotleMetrics;
  /** The same numbers, split by where the model ran. */
  byLocation: Record<ModelLocation, AristotleMetrics>;
  /** User verdict against a second model's verdict (`aristotle:audit`). */
  judge: JudgeAgreement;
  /** Sessions held in an editor that called `record_inquiry_outcome`. */
  editor: EditorMetrics;
  /** Times an editor loaded the skill, whether or not it reported an outcome. */
  editorSkillLoads: Record<ModelLocation, number>;
}

/**
 * Everything the Aristotle page and the admin dashboard show about the skill.
 * `allUsers` is the caller's decision (admins only); this function trusts it.
 */
export async function loadAristotleMetrics({
  userId,
  allUsers,
}: {
  userId: string;
  allUsers: boolean;
}): Promise<AristotleMetricsReport> {
  const owner = allUsers ? {} : { userId };
  const editorRows = {
    skillName: ARISTOTLE_SKILL_NAME,
    environment: { not: 'test' },
    // Only rows the server stamped; see SERVER_STAMPED.
    origin: { not: null },
    ...owner,
  };

  const [sessions, inquiries, skillLoads] = await Promise.all([
    prisma.maieuticSession.findMany({
      where: owner,
      orderBy: { updatedAt: 'desc' },
      take: METRICS_ROW_LIMIT,
      select: {
        outcome: true,
        judgedOutcome: true,
        turns: {
          orderBy: { createdAt: 'asc' },
          select: {
            role: true,
            violations: true,
            directAnswerRequest: true,
            modelLocation: true,
            draftViolations: true,
            questionsCut: true,
          },
        },
      },
    }),
    prisma.analyticsEvent.findMany({
      where: { ...editorRows, kind: 'tool_call' },
      orderBy: { createdAt: 'desc' },
      take: METRICS_ROW_LIMIT,
      select: { provider: true, metadata: true },
    }),
    prisma.analyticsEvent.groupBy({
      by: ['provider'],
      where: { ...editorRows, kind: 'skill_invocation' },
      _count: { _all: true },
    }),
  ]);

  const editorSkillLoads: Record<ModelLocation, number> = {
    local: 0,
    cloud: 0,
    unknown: 0,
  };
  for (const group of skillLoads) {
    editorSkillLoads[locationOfProvider(group.provider)] += group._count._all;
  }

  return {
    scope: allUsers ? 'all-users' : 'own',
    capped: sessions.length === METRICS_ROW_LIMIT,
    metrics: summarizeSessions(sessions),
    byLocation: summarizeByLocation(sessions),
    judge: summarizeJudgeAgreement(sessions),
    editor: summarizeEditorInquiries(inquiries),
    editorSkillLoads,
  };
}
