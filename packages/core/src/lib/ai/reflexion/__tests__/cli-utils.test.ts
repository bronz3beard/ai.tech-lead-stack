import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
  costLimitFrom,
  parseYamlAnswers,
  formatInterviewMd,
} from '../../../../../scripts/reflexion-loop-utils';
import { allSessionsNote, limitFlag, limitReachedText } from '../limits';

describe('the spending of the whole run', () => {
  it('is said in one line when it was recorded', () => {
    const usage = { allSessions: { totalTokens: 12345, costUsd: 3.5 } };

    expect(allSessionsNote(usage)).toBe(
      'Spent over all sessions of this run: $3.50 and 12,345 tokens.'
    );
  });

  it('gives an amount below a cent with two significant digits', () => {
    const usage = { allSessions: { totalTokens: 10, costUsd: 0.000042 } };

    expect(allSessionsNote(usage)).toBe(
      'Spent over all sessions of this run: $0.000042 and 10 tokens.'
    );
  });

  // A token limit with models that have no price: $0.00 would read as free.
  it('gives tokens only when no model of the run had a price', () => {
    const usage = {
      allSessions: { totalTokens: 12345, costUsd: 0 },
      unpricedModels: ['acme/x'],
    };

    expect(allSessionsNote(usage)).toBe(
      'Spent over all sessions of this run: 12,345 tokens. The cost is unknown.'
    );
  });

  it('is not said when it was not recorded (no cost or token limit)', () => {
    expect(allSessionsNote({})).toBeUndefined();
    expect(allSessionsNote(undefined)).toBeUndefined();
  });
});

describe('a limit that earlier sessions reached', () => {
  it.each([
    [
      'command',
      { kind: 'cost', spent: 4, limit: 3 },
      'This run has already spent $4.00 of its $3.00 limit, over all sessions. Pass a higher --max-cost-usd to go on.',
    ],
    [
      'command',
      { kind: 'tokens', spent: 12000, limit: 10000 },
      'This run has already used 12,000 tokens of its 10,000-token limit, over all sessions. Pass a higher --max-tokens to go on.',
    ],
    [
      'tool',
      { kind: 'cost', spent: 0.0042, limit: 0.004 },
      'This run has already spent $0.0042 of its $0.004 limit, over all sessions. The reflexion_resume tool takes no limit: to go on, resume the run with the reflexion command and a higher --max-cost-usd, or start a new run.',
    ],
    // A limit from this session's answer: a higher flag cannot help.
    [
      'command',
      { kind: 'cost', spent: 2, limit: 1, fromAnswer: true },
      'This run has already spent $2.00 of its $1.00 limit, over all sessions. That limit came from your answer to a limit question: answer it with a higher value to go on. A --max-cost-usd you pass on the same resume caps that answer.',
    ],
    // Amounts below a cent keep two significant digits: never "$0.00".
    [
      'command',
      { kind: 'cost', spent: 0.00004, limit: 0.0000005 },
      'This run has already spent $0.00004 of its $0.0000005 limit, over all sessions. Pass a higher --max-cost-usd to go on.',
    ],
    [
      'tool',
      { kind: 'tokens', spent: 12000, limit: 10000, fromAnswer: true },
      'This run has already used 12,000 tokens of its 10,000-token limit, over all sessions. That limit came from your answer to a limit question: answer it with a higher value to go on.',
    ],
  ] as const)('is said in one line for the %s', (surface, reached, text) => {
    expect(limitReachedText(reached, surface)).toBe(text);
  });
});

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
