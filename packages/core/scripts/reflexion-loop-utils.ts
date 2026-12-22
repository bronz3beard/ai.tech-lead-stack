import { Answers } from '../src/lib/ai/reflexion/schema';

export function parseYamlAnswers(text: string): Answers {
  // If it's a markdown file with a fenced block, extract the block
  const match = text.match(/```yaml answers:\s*([\s\S]*?)```/);
  const yamlContent = match ? match[1] : text;

  const lines = yamlContent.split('\n');
  const result: any = { decisions: [] };
  let inDecisions = false;
  let currentDecision: any = null;

  for (let line of lines) {
    line = line.replace(/#.*$/, ''); // strip comments
    if (!line.trim()) continue;

    const runIdMatch = line.match(/^runId:\s*"?([^"]+)"?$/);
    if (runIdMatch) {
      result.runId = runIdMatch[1].trim();
      continue;
    }

    const directiveMatch = line.match(/^directive:\s*"?([^"]+)"?$/);
    if (directiveMatch) {
      result.directive = directiveMatch[1].trim();
      continue;
    }

    if (line.match(/^decisions:/)) {
      inDecisions = true;
      continue;
    }

    if (inDecisions) {
      const idMatch = line.match(/^\s*-\s*id:\s*"?([^"]+)"?$/);
      if (idMatch) {
        if (currentDecision) result.decisions.push(currentDecision);
        currentDecision = { id: idMatch[1].trim() };
        continue;
      }
      const answerMatch = line.match(/^\s*answer:\s*"?([^"]*)"?$/);
      if (answerMatch && currentDecision) {
        currentDecision.answer = answerMatch[1].trim();
      }
    }
  }
  if (currentDecision) result.decisions.push(currentDecision);

  return result as Answers;
}

/** The limits the command takes as text: whole numbers only, and an example. */
const LIMITS: Record<
  string,
  { whole: boolean; example: number; name?: string; drop?: string }
> = {
  '--max-cost-usd': { whole: false, example: 3 },
  REFLEXION_MAX_COST_USD: { whole: false, example: 3 },
  // In the GitHub issue runner the limit cannot be removed: unset means 3.
  'runner REFLEXION_MAX_COST_USD': {
    whole: false,
    example: 3,
    name: 'REFLEXION_MAX_COST_USD',
    drop: 'remove the repository variable: the issue runner then uses 3',
  },
  '--max-tokens': { whole: true, example: 200000 },
  '--max-wallclock-ms': { whole: true, example: 600000 },
  REFLEXION_MAX_WALLCLOCK_MS: { whole: true, example: 600000 },
};

/**
 * A limit given as text. Undefined when it is not given. Throws when it is not
 * a plain decimal number above 0 ("abc", "0", "0x10", "1e3", nothing after the
 * flag): a limit that cannot be read must never mean "no limit".
 */
export function limitFlag(
  name: string,
  value: string | undefined
): number | undefined {
  if (value === undefined) return undefined;
  const { whole, example, name: label = name, drop: runnerDrop } = LIMITS[name];
  const plain = whole ? /^\d+$/ : /^(\d+(\.\d*)?|\.\d+)$/;
  if (plain.test(value.trim()) && Number(value) > 0) return Number(value);
  const drop = name.startsWith('--')
    ? 'leave it out to run without that limit'
    : (runnerDrop ??
      `remove it to run without ${whole ? 'that' : 'a cost'} limit`);
  throw new Error(
    `${label} must be a ${whole ? 'whole ' : ''}number above 0, for example ${example}. It is "${value}". Fix it, or ${drop}.`
  );
}

/**
 * The cost limit of a run: `--max-cost-usd` when given, else
 * REFLEXION_MAX_COST_USD. `--tier local` has none. Throws for a flag or a
 * setting that is not a plain number above 0.
 */
export function costLimitFrom(from: {
  flag?: string;
  env?: string;
  tier?: string;
  /** True when the GitHub issue runner set the limit. */
  byRunner?: boolean;
}): number | undefined {
  // Read first, so a value that cannot be read is an error for every tier.
  const flag = limitFlag('--max-cost-usd', from.flag);
  const setting = from.env?.trim() || undefined;
  const name = `${from.byRunner ? 'runner ' : ''}REFLEXION_MAX_COST_USD`;
  const env = limitFlag(name, setting);
  return from.tier === 'local' ? undefined : (flag ?? env);
}

export function formatInterviewMd(runId: string, questions: any[]): string {
  const md = [
    '# Reflexion Loop Interview',
    '',
    'The Adjudicator requires human input to proceed.',
    '',
    '## Questions',
  ];

  for (const q of questions) {
    md.push(`**${q.id}** [${q.target} \`${q.ref}\`]: ${q.question}`);
    md.push(`*Why: ${q.why}*`);
    md.push('');
  }

  md.push('## Answers');
  md.push(
    'Fill in the `answer` fields below, or set `directive` to `approve` or `stop`.'
  );
  md.push('```yaml answers:');
  md.push(`runId: "${runId}"`);
  md.push('# directive: "approve"');
  md.push('decisions:');

  for (const q of questions) {
    md.push(`  - id: "${q.id}"`);
    md.push(`    answer: ""`);
  }

  md.push('```');

  return md.join('\n');
}
