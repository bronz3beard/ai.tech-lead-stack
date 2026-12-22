import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  costLimitFrom,
  parseYamlAnswers,
  formatInterviewMd,
} from '../../../../../scripts/reflexion-loop-utils';
import { limitFlag } from '../limits';

describe('the cost limit of a run of the command', () => {
  const scripts = path.join(__dirname, '../../../../../scripts');
  const read = (file: string) => readFileSync(path.join(scripts, file), 'utf8');

  it.each([
    ['the env setting when no flag is given', { env: '3' }, 3],
    ['the flag, over the env setting', { flag: '1.5', env: '3' }, 1.5],
    [
      'none for --tier local',
      { flag: '1', env: '3', tier: 'local' },
      undefined,
    ],
    ['none when nothing is set', { env: ' ' }, undefined],
    ['a plain decimal', { flag: '0.5' }, 0.5],
  ])('is %s', (_, from, limit) => {
    expect(costLimitFrom(from)).toBe(limit);
  });

  it.each(['abc', '0', '-1', '', ' ', '0x10', '1e3', 'Infinity', '--auto'])(
    'refuses --max-cost-usd "%s" with a clear error',
    (flag) => {
      expect(() => costLimitFrom({ flag, env: '3' })).toThrow(
        `--max-cost-usd must be a number above 0, for example 3. It is "${flag}". Fix it, or leave it out to run without that limit.`
      );
    }
  );

  it.each([
    ['--max-tokens', 'abc', 'for example 200000. It is "abc".'],
    ['--max-tokens', '1.5', 'must be a whole number above 0'],
    ['--max-wallclock-ms', '0x10', 'for example 600000. It is "0x10".'],
  ])('refuses %s %s too', (name, value, text) => {
    expect(() => limitFlag(name, value)).toThrow(`${name} must be a`);
    expect(() => limitFlag(name, value)).toThrow(text);
    expect(limitFlag(name, '5000')).toBe(5000);
    expect(limitFlag(name, undefined)).toBeUndefined();
  });

  it('refuses a limit it cannot read for --tier local too, though it then uses none', () => {
    const local = { tier: 'local' };
    expect(() => costLimitFrom({ ...local, flag: 'abc' })).toThrow(
      '--max-cost-usd must be a number above 0'
    );
    expect(() => costLimitFrom({ ...local, env: 'abc' })).toThrow(
      'REFLEXION_MAX_COST_USD must be a number above 0'
    );
    expect(() => limitFlag('REFLEXION_MAX_WALLCLOCK_MS', '10m')).toThrow(
      'REFLEXION_MAX_WALLCLOCK_MS must be a whole number above 0, for example 600000. It is "10m". Fix it, or remove it to run without that limit.'
    );
    expect(read('reflexion-loop.ts')).toContain(
      "limitFlag('REFLEXION_MAX_WALLCLOCK_MS', wallClockSetting)"
    );
  });

  it.each(['abc', '0', '-1', 'Infinity', '0x10', '1e3'])(
    'refuses REFLEXION_MAX_COST_USD=%s with a clear error',
    (env) => {
      expect(() => costLimitFrom({ env })).toThrow(
        `REFLEXION_MAX_COST_USD must be a number above 0, for example 3. It is "${env}". Fix it, or remove it to run without a cost limit.`
      );
    }
  );

  it('does not say "remove it to run without a limit" in the issue runner', () => {
    expect(() => costLimitFrom({ env: 'abc', byRunner: true })).toThrow(
      'REFLEXION_MAX_COST_USD must be a number above 0, for example 3. It is "abc". Fix it, or remove the repository variable: the issue runner then uses 3.'
    );
    expect(costLimitFrom({ env: '2', byRunner: true })).toBe(2);
  });

  it('is read by the command: the issue runner sets it for its child process', () => {
    const runner = read('reflexion-issue-runner.cjs');
    expect(runner).toContain('REFLEXION_MAX_COST_USD: maxCostUsd,');
    expect(runner).toContain("REFLEXION_COST_LIMIT_FROM: 'runner',");
    expect(read('reflexion-loop.ts')).toContain(
      "process.env.REFLEXION_COST_LIMIT_FROM === 'runner'"
    );
    expect(read('reflexion-loop.ts')).toContain(
      'env: process.env.REFLEXION_MAX_COST_USD'
    );
  });
});

describe('CLI logic', () => {
  it('parses answers block from plain YAML', () => {
    const yaml = `
runId: "run-123"
directive: "approve"
decisions:
  - id: "q1"
    answer: "yes, sounds good"
`;
    const ans = parseYamlAnswers(yaml);
    expect(ans.runId).toBe('run-123');
    expect(ans.directive).toBe('approve');
    expect(ans.decisions).toHaveLength(1);
    expect(ans.decisions[0].id).toBe('q1');
    expect(ans.decisions[0].answer).toBe('yes, sounds good');
  });

  it('parses answers block from fenced block in markdown', () => {
    const md = `
Some text
\`\`\`yaml answers:
runId: "run-456"
decisions:
  - id: "q2"
    answer: "nope"
\`\`\`
Other text
`;
    const ans = parseYamlAnswers(md);
    expect(ans.runId).toBe('run-456');
    expect(ans.decisions[0].id).toBe('q2');
    expect(ans.decisions[0].answer).toBe('nope');
  });

  it('formats interview.md correctly', () => {
    const questions = [
      {
        id: 'q1',
        target: 'plan' as const,
        ref: '## Setup',
        question: 'What version?',
        why: 'Need to know',
      },
    ];
    const md = formatInterviewMd('run-789', questions);
    expect(md).toContain('## Questions');
    expect(md).toContain('**q1** [plan `## Setup`]: What version?');
    expect(md).toContain('```yaml answers:');
    expect(md).toContain('runId: "run-789"');
    expect(md).toContain('id: "q1"');
    expect(md).toContain('answer: ""');
  });
});
