/**
 * Aristotle audit: a second model reads stored sessions that users have rated
 * and gives its own verdict (discovered / told / unresolved). The result is
 * stored beside the user's verdict, and the admin dashboard shows how often
 * the two agree. The verdict buttons are self-reported; this is the check on
 * them.
 *
 * Run from the repo root, by someone allowed to read every user's sessions:
 *   pnpm run aristotle:audit                    newest 20 rated, unaudited sessions
 *   pnpm run aristotle:audit -- --limit 50
 *   pnpm run aristotle:audit -- --judge <id>    judge model (default: a vendor
 *                                               other than the one that replied)
 *   pnpm run aristotle:audit -- --recheck       include sessions already audited
 *   pnpm run aristotle:audit -- --dry-run       print verdicts, store nothing
 *
 * PRIVACY: this sends the full text of each chosen conversation to the judge
 * model's vendor, which is usually NOT the vendor the user was talking to. Use
 * --judge "$LOCAL_MODEL_NAME" to keep the text on this machine.
 *
 * Needs DATABASE_URL and a model key (or a local model) in the environment or
 * the repo's .env. Prints ids and verdicts only, never conversation text.
 */
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { generateText, Output } from 'ai';
import {
  AUDIT_SYSTEM,
  AuditVerdictSchema,
  buildAuditPrompt,
} from '../src/lib/aristotle/audit';
import { summarizeJudgeAgreement } from '../src/lib/aristotle/session-metrics';
import {
  buildModel,
  DEFAULT_MODELS,
  hasKey,
  pickOtherVendor,
} from './aristotle-models';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 200;

interface Options {
  limit: number;
  judgeModel?: string;
  recheck: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): Options {
  const valueOf = (flag: string) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const limit = Number(valueOf('--limit') ?? DEFAULT_LIMIT);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new Error(`--limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  }
  return {
    limit,
    judgeModel: valueOf('--judge') ?? process.env.ARISTOTLE_EVAL_JUDGE_MODEL,
    recheck: argv.includes('--recheck'),
    dryRun: argv.includes('--dry-run'),
  };
}

/** The vendor other than the one that wrote the replies, when that is known. */
function judgeFor(tutorModel: string | null): string | undefined {
  if (tutorModel) {
    try {
      const other = pickOtherVendor(tutorModel);
      if (other) return other;
    } catch {
      // An id no provider rule matches (a local model since renamed): fall through.
    }
  }
  return DEFAULT_MODELS.find(hasKey);
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));

  const sessions = await prisma.maieuticSession.findMany({
    where: {
      outcome: { not: null },
      ...(options.recheck ? {} : { judgedAt: null }),
    },
    orderBy: { updatedAt: 'desc' },
    take: options.limit,
    select: {
      id: true,
      outcome: true,
      updatedAt: true,
      turns: {
        orderBy: { createdAt: 'asc' },
        select: { role: true, content: true, model: true },
      },
    },
  });

  if (sessions.length === 0) {
    console.log('No rated session is waiting for an audit.');
    return 0;
  }

  const audited: { outcome: string | null; judgedOutcome: string }[] = [];
  let failed = 0;

  // One call at a time keeps provider rate limits out of the results.
  for (const session of sessions) {
    const replies = session.turns.filter((turn) => turn.role === 'assistant');
    const tutorModel = replies[replies.length - 1]?.model ?? null;
    const judgeModel = options.judgeModel ?? judgeFor(tutorModel);
    if (!judgeModel) {
      console.error(
        'Aristotle audit STOPPED: no judge model has a key (ANTHROPIC_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY), and --judge was not given.'
      );
      return 1;
    }

    try {
      const { output } = await generateText({
        model: buildModel(judgeModel),
        output: Output.object({ schema: AuditVerdictSchema }),
        system: AUDIT_SYSTEM,
        prompt: buildAuditPrompt(session.turns),
      });

      if (!options.dryRun) {
        await prisma.maieuticSession.update({
          where: { id: session.id },
          data: {
            judgedOutcome: output.outcome,
            judgeModel,
            judgedAt: new Date(),
            // An audit is not activity: keep the session's place in the user's list.
            updatedAt: session.updatedAt,
          },
        });
      }

      audited.push({ outcome: session.outcome, judgedOutcome: output.outcome });
      console.log(
        `${session.outcome === output.outcome ? 'AGREE   ' : 'DISAGREE'}  ${session.id}  ` +
          `user: ${session.outcome}  judge (${judgeModel}): ${output.outcome}`
      );
    } catch (err) {
      failed += 1;
      console.error(
        `FAILED    ${session.id}  ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const agreement = summarizeJudgeAgreement(
    audited.map((entry) => ({ ...entry, turns: [] }))
  );
  console.log(
    `\n${agreement.agreed}/${agreement.audited} agree` +
      (failed > 0 ? ` · ${failed} could not be judged` : '') +
      (options.dryRun ? ' · dry run: nothing stored' : '')
  );

  return failed === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error('Aristotle audit crashed:', err);
    process.exit(1);
  });
