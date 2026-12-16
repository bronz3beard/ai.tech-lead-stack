import { z } from 'zod';

export type PlanContractViolation = {
  pillar: 'gstackDiagnosis' | 'atomicBatches' | 'productionEthos' | 'modernWeb';
  severity: 'fatal' | 'warn';
  message: string;
  locus: string;
};

export type PlanContractTask = {
  index: number;
  hasVerificationGate: boolean;
  declaredLocClaim: boolean;
  bigBangSignals: string[];
};

export const PlanContractReportSchema = z.object({
  hasPhase0: z.boolean(),
  tasks: z.array(
    z.object({
      index: z.number(),
      hasVerificationGate: z.boolean(),
      declaredLocClaim: z.boolean(),
      bigBangSignals: z.array(z.string()),
    })
  ),
  violations: z.array(
    z.object({
      pillar: z.enum([
        'gstackDiagnosis',
        'atomicBatches',
        'productionEthos',
        'modernWeb',
      ]),
      severity: z.enum(['fatal', 'warn']),
      message: z.string(),
      locus: z.string(),
    })
  ),
  passesStructuralGate: z.boolean(),
});

export type PlanContractReport = z.infer<typeof PlanContractReportSchema>;

/** `[S1]` at the start of a task opens a slice; untagged tasks stay in it. */
const SLICE_TAG = /^\s*\[(S\d+)\]/i;
const TEST_ARTEFACT =
  /\.test\.|\.spec\.|__tests__\/|_test\.|\.feature\b|(?:^|[/\s`])tests?\/|(?:^|[/\s`])test_[\w-]+\.|[A-Za-z]Tests?\.[a-z]+/;
const TEST_COMMAND =
  /\b(tests?|specs?|jest|vitest|mocha|pytest|playwright|cypress|rspec|phpunit|junit)\b/i;
/**
 * Commands a Verification may start with, beyond the npm-centred tokens the
 * check has always accepted: other runtimes, package managers and test
 * runners, so a plan for any stack can pass.
 */
const OTHER_RUNNERS =
  /\b(node|deno|bun|yarn|python3?|pytest|vitest|playwright|cargo|dotnet|gradlew?|mvn|rspec|phpunit|go (test|run|build|vet))\b/i;
/** Words that say a test fails without saying how. */
const GENERIC_WORDS = new Set(
  'a an and be error errors fail failed failing fails failure is it must red should test tests that the this to will with'.split(
    ' '
  )
);

/**
 * What the first task of a slice lacks (chain contract: it writes the
 * acceptance test, runs it and states the expected failure). Empty when the
 * task is compliant.
 */
function sliceFirstGaps(chunk: string): string[] {
  // One line, as the Verification check does: Prettier and LLM output wrap.
  const text = chunk.replace(/\s+/g, ' ');
  const gaps: string[] = [];

  const label = /Expected failure:\s*(.*?)(?:\.\s|\.?$)/i.exec(text);
  if (!label) {
    gaps.push('the "Expected failure:" label');
  } else {
    const words = label[1].split(' ').filter(Boolean);
    const specific = words.filter(
      (w) => !GENERIC_WORDS.has(w.toLowerCase().replace(/[^a-z0-9_]/g, ''))
    );
    if (words.length < 3 || specific.length === 0) {
      gaps.push(
        'a specific expected failure (the assertion or error, in at least three words)'
      );
    }
  }
  if (!TEST_ARTEFACT.test(text)) gaps.push('a named test file');
  const verification = /Verification:(.*)/i.exec(text)?.[1] ?? '';
  if (!TEST_COMMAND.test(verification)) {
    gaps.push('a Verification command that runs a test');
  }
  return gaps;
}

const CODE_EXT =
  '(?:tsx?|jsx?|mjs|cjs|py|go|rs|java|kt|cs|rb|php|swift|c|h|cpp|s?css|sql|prisma|sh|json|ya?ml|toml)';
/** A path in backticks, or a bare one with a folder (so "Node.js" is not one). */
const CODE_FILE = new RegExp(
  '`([\\w\\-./]+\\.' +
    CODE_EXT +
    ')`|\\b([\\w\\-.]*/[\\w\\-./]*\\.' +
    CODE_EXT +
    ')\\b',
  'gi'
);

/** True when the task names a code file that is not a test. */
function namesNonTestCode(chunk: string): boolean {
  return [...chunk.matchAll(CODE_FILE)].some(
    (m) => !TEST_ARTEFACT.test(m[1] ?? m[2])
  );
}

/** The reason given after "Behaviour change: none", or null. */
function exemptionReason(planMarkdown: string): string | null {
  const text = planMarkdown.replace(/\s+/g, ' ');
  const found = /Behaviou?r change:\s*none\b[\s.,;:-]*(.*?)(?:\.\s|\.?$)/i.exec(
    text
  );
  return found?.[1].trim() || null;
}

export function validatePlanContract(planMarkdown: string): PlanContractReport {
  const violations: PlanContractViolation[] = [];
  const tasks: PlanContractTask[] = [];
  let hasPhase0 = false;

  // A section ends at the next level-2 heading that starts a line, or at the
  // end of the plan. A "###" sub-heading, or "##" inside a line, does not end
  // it (it used to, which left every task after a sub-heading unchecked).

  // 1. gstackDiagnosis (fatal)
  const phase0Regex = /## Phase 0[\s\S]*?(?=\n##(?!#)|$)/i;
  const phase0Match = phase0Regex.exec(planMarkdown);

  if (phase0Match) {
    hasPhase0 = true;
    const phase0Content = phase0Match[0];
    const techKeywords = [
      'language',
      'framework',
      'package.json',
      'tsconfig',
      'dependency',
      'next.js',
      'react',
      'node',
      'typescript',
      'tailwind',
      'prisma',
    ];
    const hasTech = techKeywords.some((kw) =>
      phase0Content.toLowerCase().includes(kw)
    );
    if (!hasTech) {
      violations.push({
        pillar: 'gstackDiagnosis',
        severity: 'fatal',
        message:
          'Phase 0 section is present but appears to be empty or generic. It must mention the language, framework, package.json, or specific stack details.',
        locus: 'Phase 0 - Stack Diagnosis',
      });
    }
  } else {
    violations.push({
      pillar: 'gstackDiagnosis',
      severity: 'fatal',
      message:
        'Missing "## Phase 0 - Stack Diagnosis" section. The plan must explicitly state the detected stack.',
      locus: 'Global',
    });
  }

  // 2. productionEthos (fatal) - Plan level Risks & Verification
  const risksRegex = /## Risks & Verification[\s\S]*?(?=\n##(?!#)|$)/i;
  const risksMatch = risksRegex.exec(planMarkdown);
  if (!risksMatch) {
    violations.push({
      pillar: 'productionEthos',
      severity: 'fatal',
      message: 'Missing "## Risks & Verification" section.',
      locus: 'Global',
    });
  }

  // Extract tasks from Atomic Task List
  const tasksRegex = /## Atomic Task List\s*([\s\S]*?)\s*(?=\n##(?!#)|$)/i;
  const tasksMatch = tasksRegex.exec(planMarkdown);

  if (tasksMatch) {
    const taskListContent = tasksMatch[1];

    // Split by numbered list e.g., "1. ", "2. "
    const taskChunks = taskListContent
      .split(/(?:^|\n)\d+\.\s+/)
      .filter((c) => c.trim().length > 0);

    // Slice-first: a tag opens a slice and covers the untagged tasks after it;
    // a plan with no tags is one slice.
    let currentSlice: string | null = null;
    const sliceFirstFindings: {
      taskIndex: number;
      slice: string;
      gaps: string[];
    }[] = [];
    const changesCode = taskChunks.some(namesNonTestCode);

    taskChunks.forEach((chunk, idx) => {
      const taskIndex = idx + 1;
      const bigBangSignals: string[] = [];
      let hasVerificationGate = false;
      let declaredLocClaim = false;

      const sliceTag = SLICE_TAG.exec(chunk)?.[1].toUpperCase() ?? null;
      const opensSlice =
        idx === 0 || (sliceTag !== null && sliceTag !== currentSlice);
      if (sliceTag) currentSlice = sliceTag;
      if (opensSlice) {
        const gaps = sliceFirstGaps(chunk);
        if (gaps.length > 0) {
          sliceFirstFindings.push({
            taskIndex,
            slice: sliceTag ? `slice ${sliceTag}` : 'the plan',
            gaps,
          });
        }
      }

      // Extract file paths
      const filePathsRegex =
        /(?:`([a-zA-Z0-9_\-/.]+\.(?:ts|tsx|js|py|jsx|css|scss|md|prisma))`)|\b([a-zA-Z0-9_\-/.]+\.(?:ts|tsx|js|py|jsx|css|scss|prisma))\b/gi;
      const paths = [...chunk.matchAll(filePathsRegex)].map(
        (m) => m[1] || m[2]
      );
      // Remove duplicates and normalise
      const uniquePaths = Array.from(
        new Set(paths.map((p) => p.toLowerCase()))
      );

      if (uniquePaths.length >= 3) {
        bigBangSignals.push(
          `Mentions >= 3 files: ${uniquePaths.slice(0, 3).join(', ')}`
        );
      }

      const andChaining = /(create|edit|modify|add)[^.]*? and /i.test(chunk);
      if (andChaining && uniquePaths.length >= 2) {
        const hasTestFile = uniquePaths.some(
          (p) => p.includes('.test.') || p.includes('.spec.')
        );
        if (!(uniquePaths.length === 2 && hasTestFile)) {
          bigBangSignals.push(`Mentions "and" chaining file edits.`);
        }
      }

      if (bigBangSignals.length > 0) {
        violations.push({
          pillar: 'atomicBatches',
          severity: 'fatal',
          message: `Task ${taskIndex} appears to be a "big bang" step combining too many changes: ${bigBangSignals.join(' ')}. Split this task into smaller atomic slices.`,
          locus: `Task ${taskIndex}`,
        });
      }

      // Check LOC claim
      if (/<\s*100\s*(LOC|lines)/i.test(chunk)) {
        declaredLocClaim = true;
        // warn if it lacks concrete files
        if (uniquePaths.length === 0) {
          violations.push({
            pillar: 'atomicBatches',
            severity: 'warn',
            message: `Task ${taskIndex} claims <100 LOC but doesn't mention any concrete file scope.`,
            locus: `Task ${taskIndex}`,
          });
        }
      }

      // Check components count
      const componentsCount = (
        chunk.match(/components?\/[a-zA-Z0-9_]+/gi) || []
      ).length;
      if (componentsCount >= 4 || /around \d{3,}\s+lines/i.test(chunk)) {
        violations.push({
          pillar: 'atomicBatches',
          severity: 'warn',
          message: `Task ${taskIndex} might exceed 100 LOC (creates 4+ components or explicitly mentions many lines).`,
          locus: `Task ${taskIndex}`,
        });
      }

      // Check Verification
      if (/Verification:/i.test(chunk)) {
        hasVerificationGate = true;
        // Read the whole step, not just its first line: Markdown reflow (the
        // repo's Prettier uses proseWrap: always) and LLM output can put the
        // command on the next line. Collapsing whitespace also keeps the
        // fake-phrase check working when a phrase wraps.
        const verificationMatch = /Verification:([\s\S]*)/i.exec(chunk);
        const verificationText = (
          verificationMatch ? verificationMatch[1] : chunk
        ).replace(/\s+/g, ' ');

        const runnableTokens = [
          'npm',
          'pnpm',
          'tsc',
          'jest',
          'curl',
          'run',
          'npx',
        ];
        const hasRunnableToken =
          runnableTokens.some((t) =>
            verificationText.toLowerCase().includes(t)
          ) || OTHER_RUNNERS.test(verificationText);
        const isFake =
          /(looks correct|seems right|assumed to pass|tested manually)/i.test(
            verificationText
          );

        if (!hasRunnableToken || isFake) {
          violations.push({
            pillar: 'productionEthos',
            severity: 'fatal',
            message: `Task ${taskIndex} has a fake or missing verification command. Must include a runnable token (npm, tsc, jest, curl, etc.) and evidence.`,
            locus: `Task ${taskIndex}`,
          });
        }
      } else {
        violations.push({
          pillar: 'productionEthos',
          severity: 'fatal',
          message: `Task ${taskIndex} is missing a "Verification:" step.`,
          locus: `Task ${taskIndex}`,
        });
      }

      tasks.push({
        index: taskIndex,
        hasVerificationGate,
        declaredLocClaim,
        bigBangSignals,
      });
    });

    // A plan may declare that it changes no behaviour. That is honoured only
    // when no task names a non-test code file, and it still reaches the critic
    // as a warn.
    const reason =
      sliceFirstFindings.length > 0 ? exemptionReason(planMarkdown) : null;
    if (reason && !changesCode) {
      violations.push({
        pillar: 'productionEthos',
        severity: 'warn',
        message: `No slice-first test: the plan declares "Behaviour change: none" (${reason}). Judge whether that holds.`,
        locus: 'Global',
      });
    } else {
      const refused = reason
        ? ' The "Behaviour change: none" exemption does not apply: a task names a code file.'
        : '';
      for (const { taskIndex, slice, gaps } of sliceFirstFindings) {
        violations.push({
          pillar: 'productionEthos',
          severity: 'fatal',
          message: `Task ${taskIndex} opens ${slice} but is not a slice-first test task. It is missing: ${gaps.join('; ')}. The first task of a slice writes the acceptance test, runs it, and states "Expected failure: <assertion or error>".${refused}`,
          locus: `Task ${taskIndex}`,
        });
      }
    }
  } else {
    violations.push({
      pillar: 'atomicBatches',
      severity: 'fatal',
      message: 'Missing "## Atomic Task List" section.',
      locus: 'Global',
    });
  }

  // 5. modernWeb (warn)
  if (/document\.execCommand/i.test(planMarkdown)) {
    violations.push({
      pillar: 'modernWeb',
      severity: 'warn',
      message:
        'Plan uses deprecated legacy web API: document.execCommand. Suggest modern equivalent (e.g., Clipboard API).',
      locus: 'Global',
    });
  }

  const passesStructuralGate = !violations.some((v) => v.severity === 'fatal');

  return {
    hasPhase0,
    tasks,
    violations,
    passesStructuralGate,
  };
}
