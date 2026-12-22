import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as df from '../delivery-forecast.mjs';
import { BEFORE_AI, RESAMPLES, pace as paceOf } from '../forecast/baseline.mjs';
import { MAX_WEEKS, MIN_WEEKS_TO_SIMULATE } from '../forecast/simulate.mjs';
import { workingDays } from '../slice-baseline.mjs';

const { forecast, report, velocity, weeklyCounts } = df;

const STEADY = Array(10).fill(5);
const THIN = [4, 6, 5, 7, 3];

const at = (iso) => Date.parse(iso);

describe('weeklyCounts', () => {
  // 2026-10-05 is a Monday. Weeks run Monday 00:00 to Monday 00:00, in UTC.
  const done = ['2026-10-05', '2026-10-11T23:59:59Z', '2026-10-20'].map(at);
  const counts = (since, now, times = done) =>
    weeklyCounts(times, { since: at(since), now: at(now) });

  it('counts each whole week, a week with nothing as 0', () => {
    assert.deepStrictEqual(counts('2026-10-05', '2026-10-26'), [2, 0, 1]);
    assert.deepStrictEqual(counts('2026-10-05', '2026-10-26', []), [0, 0, 0]);
  });

  it('leaves out the part weeks at both ends', () => {
    assert.deepStrictEqual(counts('2026-10-07', '2026-10-24T12:00Z'), [0]);
    assert.deepStrictEqual(counts('2026-10-07', '2026-10-12'), []);
  });

  it('keeps 7-day weeks over a clock change and a year end', () => {
    // Clocks go back on 2026-10-25 (Europe) and 2026-11-01 (United States).
    const times = ['2026-10-25T23:30:00Z', '2027-01-01'].map(at);
    const weeks = counts('2026-10-19', '2027-01-11', times);
    assert.strictEqual(weeks.join(''), '100000000010');
  });

  it('rejects a window that is not two numbers of milliseconds', () => {
    for (const window of [
      { since: 0, now: NaN },
      { since: '2026-10-05', now: at('2026-10-26') },
      { since: 0 },
    ])
      assert.throws(
        () => weeklyCounts(done, window),
        /since and now must be numbers \(milliseconds\)/
      );
  });
});

describe('velocity: low, typical and high rate, or null under 5 weeks', () => {
  for (const [samples, expected] of [
    [[], null],
    [[4, 6, 5, 7], null],
    [[4, 6, 5, 7, 3], '5 weeks: 3.6 5 6.4'],
    [[0, 0, 0, 0, 0], '5 weeks: 0 0 0'],
    [[0, 0, 0, 10, 10, 10], '6 weeks: 0 5 10'],
  ])
    it(`[${samples}]`, () => {
      const v = velocity(samples);
      const text = v && `${v.weeks} weeks: ${v.low} ${v.typical} ${v.high}`;
      assert.strictEqual(text, expected);
    });

  for (const samples of [[4, NaN, 5, 7, 3], [4, -1, 5, 7, 3], [1.5], 'x'])
    it(`rejects ${JSON.stringify(samples)}`, () =>
      assert.throws(
        () => velocity(samples),
        /weekly counts must be whole numbers, 0 or more/
      ));
});

describe('forecast: weeks = ceil(units / rate), dates in UTC', () => {
  const rates = { low: 3.6, typical: 5, high: 6.4 };
  const slow = { low: 0, typical: 2, high: 4 };
  const never = { low: 0, typical: 0, high: 0 };
  const dates = ({ units = 4, start = '2026-12-21', v = rates }) =>
    Object.values(forecast({ units, start, velocity: v }))
      .map((d) => `${d.weeks} ${d.date}`)
      .join(', ');
  for (const [input, expected] of [
    // Over a year end.
    [{ units: 12 }, '2 2027-01-04, 3 2027-01-11, 4 2027-01-18'],
    // Past MAX_WEEKS there is no date: one week more than the limit is given.
    [{ units: 10 ** 9 }, '521 null, 521 null, 521 null'],
    // Over a clock change (2026-10-25 and 2027-03-28 in Europe): 7-day weeks.
    [
      { units: 5, start: '2026-10-19' },
      '1 2026-10-26, 1 2026-10-26, 2 2026-11-02',
    ],
    // 18 / 3.6 is exactly 5 weeks, not 6.
    [
      { units: 18, start: '2027-03-01' },
      '3 2027-03-22, 4 2027-03-29, 5 2027-04-05',
    ],
    [{ units: 0 }, '0 2026-12-21, 0 2026-12-21, 0 2026-12-21'],
    [{ units: 0, v: never }, '0 2026-12-21, 0 2026-12-21, 0 2026-12-21'],
    [{ v: slow }, '1 2026-12-28, 2 2027-01-04, null null'],
    [{ v: never }, 'null null, null null, null null'],
  ])
    it(JSON.stringify(input), () => assert.strictEqual(dates(input), expected));

  for (const [input, message] of [
    [{ units: -1 }, /units must be a whole number, 0 or more: -1/],
    [{ units: 1.5 }, /units must be a whole number/],
    [{ start: '2026-02-30' }, /not a date \(YYYY-MM-DD\): 2026-02-30/],
    [{ start: '21/12/2026' }, /not a date/],
    [{ start: 20261221 }, /not a date/],
    [{ v: null }, /no velocity/],
  ])
    it(`rejects ${JSON.stringify(input)}`, () =>
      assert.throws(() => dates(input), message));

  it('has no pace: nothing is multiplied into the rates', () => {
    const paced = { units: 12, start: '2026-12-21', velocity: rates };
    assert.deepStrictEqual(
      forecast({ ...paced, pacePct: 50 }),
      forecast(paced)
    );
  });
});

describe('report: the fixed sentences, word for word', () => {
  const login = { name: 'login', low: 10, high: 10 };
  const billing = { name: 'billing', low: 5, high: 5 };
  const noBaseline = { reason: 'There are no items.' };
  const job = { source: 'a test', start: '2026-12-21', baseline: noBaseline };
  const text = (weekly, features = [login], more = {}) =>
    report({ weekly, features, ...job, ...more });
  const has = (output, line) =>
    assert.ok(output.split('\n').includes(line), `${line}\n---\n${output}`);

  it('exports the fixed sentences', () => {
    const against = df.PACE_NOTICE?.includes('against');
    assert.ok(against, 'PACE_NOTICE does not say "against"');
    for (const [name, sentence] of [
      [
        'PACE_NOTICE',
        'Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.',
      ],
      [
        'COMPARE_NOTICE',
        'This compares two periods. It does not show what caused the change.',
      ],
      [
        'FORECAST_NOTICE',
        'These dates are a forecast from past work. They are a range, not a commitment.',
      ],
      ['NO_LATEST', 'no latest date: in the slowest weeks nothing finished'],
      ['LOW_CONFIDENCE', 'low confidence: under 10 weeks'],
      [
        'REFORECAST',
        'Re-forecast weekly, and when the team or the kind of work changes.',
      ],
    ])
      assert.strictEqual(df[name], sentence);
    assert.match(df.NO_VELOCITY, /^NO_VELOCITY: /);
  });

  it('lists the source, the unit, the assumptions, the method and the seed in every output', () => {
    const full = text(STEADY);
    const section = full.includes('### Assumptions');
    assert.ok(section, 'report has no "Assumptions" section');
    for (const output of [full, text(THIN), text([4, 6]), text(STEADY, [])]) {
      assert.match(output, /^Source: a test, \d+ whole weeks\. Unit: /m);
      for (const line of [
        '### Assumptions',
        df.ESTABLISHED,
        df.OURS,
        df.REFORECAST,
      ])
        has(output, line);
      assert.ok(output.endsWith(`\n${df.FORECAST_NOTICE}\n`));
    }
    assert.match(full, /^Method: simulation, 10000 trials, seed \d+\./m);
  });

  it('simulates from 10 weeks: dates at 50, 85 and 95 per feature, in order', () => {
    const output = text(STEADY, [login, billing]);
    for (const line of [
      '| Feature | Low | High | Basis |',
      '| login | 10 | 10 | stated |',
      '| Feature | 50% | 85% | 95% |',
      '| login | 2027-01-04 (2 weeks) | 2027-01-04 (2 weeks) | 2027-01-04 (2 weeks) |',
      '| billing | 2027-01-11 (3 weeks) | 2027-01-11 (3 weeks) | 2027-01-11 (3 weeks) |',
      '| All features | 2027-01-11 (3 weeks) | 2027-01-11 (3 weeks) | 2027-01-11 (3 weeks) |',
    ])
      has(output, line);
    assert.ok(!output.includes(df.LOW_CONFIDENCE));
  });

  it('gives the same text for the same inputs, and uses a given seed', () => {
    const ranged = [{ name: 'login', low: 8, high: 30 }];
    const weekly = [0, 3, 9, 4, 0, 6, 2, 8, 5, 1, 7];
    assert.strictEqual(text(weekly, ranged), text(weekly, ranged));
    assert.match(text(weekly, ranged, { seed: 7 }), /trials, seed 7\./);
  });

  it('uses the three weekly rates from 5 to 9 weeks, labelled low confidence', () => {
    const output = text(THIN, [{ name: 'login', low: 6, high: 18 }]);
    for (const line of [
      'Finished items a week: low 3.6, typical 5, high 6.4.',
      `Method: three weekly rates (${df.LOW_CONFIDENCE}). Start: 2026-12-21.`,
      '| Feature | Earliest | Likely | Latest |',
      // 6 / 6.4, 12 / 5 and 18 / 3.6, each rounded up.
      '| login | 2026-12-28 (1 week) | 2027-01-11 (3 weeks) | 2027-01-25 (5 weeks) |',
    ])
      has(output, line);
  });

  it('simulates from 10 weeks, uses the three rates from 5 to 9, gives nothing under 5', () => {
    const method = (weeks) =>
      /^Method: (\w+)/m.exec(text(Array(weeks).fill(5)))?.[1] ?? 'none';
    assert.deepStrictEqual([4, 5, 9, 10].map(method), [
      'none',
      'three',
      'three',
      'simulation',
    ]);
    assert.strictEqual(MIN_WEEKS_TO_SIMULATE, 10);
  });

  it('explains the three rates, the three columns and the weeks behind the dates', () => {
    const span = { from: '2026-10-05', to: '2026-12-13' };
    const full = text(STEADY, [login], { span });
    for (const line of [
      'Low, typical and high are the 15th, 50th and 85th percentile of the weekly counts.',
      'A date in the 85% column was reached in at least 85 of 100 simulated futures.',
      '- The dates draw from all 10 weeks, 2026-10-05 to 2026-12-13, not only the current window.',
    ])
      has(full, line);
    const thin = text(THIN, [login]);
    has(
      thin,
      'Earliest is the least work at the high rate, likely the middle of the range at the typical rate, latest the most work at the low rate.'
    );
    has(thin, '- The dates draw from all 5 weeks.');
    assert.ok(!thin.includes('simulated futures'));
    assert.ok(!text([4, 6]).includes('Low, typical and high are'));
  });

  it('writes one week in the singular', () => {
    const one = report({
      weekly: [3],
      source: 'a test',
      features: [],
      start: '2026-12-21',
      baseline: noBaseline,
      span: { from: '2026-10-05', to: '2026-10-11' },
    });
    assert.match(one, /, 1 whole week from 2026-10-05 to 2026-10-11\./, one);
  });

  it('says where the dates draw from only when it prints dates', () => {
    for (const [why, output] of [
      ['no scope', text(STEADY, [])],
      ['under 5 weeks', text([4, 6, 5, 7], [login])],
      ['nothing finished', text(Array(10).fill(0), [login])],
    ]) {
      assert.ok(!output.includes('### Dates'), `${why}: dates printed`);
      assert.ok(!output.includes('The dates draw'), `${why}: ${output}`);
      for (const about of ['One item of scope', 'roadmap order', 'evenly'])
        assert.ok(!output.includes(about), `${why}: ${about}: ${output}`);
      assert.ok(output.includes('- The coming weeks look like'), output);
    }
  });

  it('states the order of the features and how the scope is drawn', () => {
    for (const line of [
      '- The features are finished in roadmap order, one after the other.',
      '- The scope of each feature is drawn evenly between its low and its high.',
    ])
      has(text(STEADY), line);
  });

  it('says so when the work runs past the limit of weeks', () => {
    const huge = [{ name: 'login', low: df.MAX_SCOPE, high: df.MAX_SCOPE }];
    const late = `later than ${MAX_WEEKS} weeks`;
    has(text(THIN, huge), `| login | ${late} | ${late} | ${late} |`);
    has(text(STEADY, huge), `| All features | ${late} | ${late} | ${late} |`);
  });

  it('says why there is no date', () => {
    const none = text([4, 6, 5, 7]);
    assert.ok(none.includes(df.NO_VELOCITY) && !none.includes('| Feature'));
    has(text(Array(10).fill(0)), df.NOTHING_FINISHED);
    has(text(STEADY, []), 'No dates: no scope was given.');
    const stuck = text([0, 0, 0, 0, 9], [login]);
    assert.ok(stuck.includes(`| ${df.NO_LATEST} |`), stuck);
  });

  it('rejects a scope that is not a range', () => {
    for (const bad of [
      { name: 'x', low: 5, high: 4 },
      { name: 'x', low: 1.5, high: 4 },
      { name: '', low: 1, high: 4 },
      { name: '  ', low: 1, high: 4 },
    ])
      assert.throws(() => text(STEADY, [bad]), /scope .* low <= high/);
    const over = { name: 'x', low: 1, high: df.MAX_SCOPE + 1 };
    assert.throws(
      () => text(STEADY, [over]),
      /scope "x" is above the limit of 10000 items/
    );
    assert.throws(
      () => text(STEADY, [login, { ...login }]),
      /the feature "login" is given twice/
    );
  });
});

describe('report: the pace, beside the forecast and never in it', () => {
  const side = (count, more) => ({
    weekly: Array(8).fill(count),
    from: '2026-03-02',
    to: '2026-04-26',
    items: 8 * count,
    types: { feat: 6, fix: 2 },
    contributors: 4,
    titles: ['Pay by card', 'Basket'],
    ...more,
  });
  const text = (baseline) =>
    report({
      weekly: STEADY,
      source: 'a test',
      features: [{ name: 'login', low: 10, high: 10 }],
      start: '2026-12-21',
      baseline,
    });
  const named = { label: 'our slowest period', work: 'the checkout rebuild' };
  const has = (output, line) =>
    assert.ok(output.split('\n').includes(line), `${line}\n---\n${output}`);

  it('writes a window of one finished item in the singular', () => {
    const one = side(0, { items: 1 });
    const output = text({ ...named, then: one, now: one });
    has(output, 'Current: 2026-03-02 to 2026-04-26, 1 finished item.');
  });

  it('prints the pace with its range, the baseline and the work it covered', () => {
    const output = text({ ...named, then: side(2), now: side(4) });
    assert.ok(output.includes('Pace: 100% ('), 'report has no pace line');
    for (const line of [
      'Baseline (our slowest period): 2026-03-02 to 2026-04-26, 16 finished items.',
      'Current: 2026-03-02 to 2026-04-26, 32 finished items.',
      'Work the baseline covered: the checkout rebuild.',
      'Pace: 100% (100% to 100%) against our slowest period. This percentage is an estimate. Work can be slower in practice.',
      df.COMPARE_NOTICE,
      'Work types then: feat 75%, fix 25%; now: feat 75%, fix 25%. Contributors then: 4; now: 4.',
      df.PACE_NOT_USED,
    ])
      has(output, line);
    assert.ok(!output.includes(df.NO_PACE));
  });

  it('says that a pace against the slowest period reads higher', () => {
    const line = df.SLOWEST_NOTE;
    assert.strictEqual(
      line,
      'Measured against the slowest period, the pace is higher than against an ordinary one.'
    );
    const lines = text({ ...named, then: side(2), now: side(4) }).split('\n');
    const at = lines.indexOf(line);
    assert.ok(at > 0, 'no line on the slowest period');
    assert.match(lines[at - 1], /^Pace is the change in a typical/);
    const before = { ...named, label: BEFORE_AI };
    const cutoff = text({ ...before, then: side(2), now: side(4) });
    assert.ok(!cutoff.includes(line), 'the line is printed with a cutoff');
    const unnamed = text({ label: named.label, then: side(2), now: side(4) });
    assert.ok(!unnamed.includes(line), 'the line is printed with no pace');
  });

  it('prints "no upper limit" when the range has none', () => {
    const then = side(1, { weekly: [0, 0, 1, 1, 1] });
    const now = side(3, { weekly: [3, 3, 3, 3, 3] });
    has(
      text({ ...named, then, now }),
      'Pace: 200% (200% to no upper limit) against our slowest period. This percentage is an estimate. Work can be slower in practice.'
    );
  });

  it('gives the same dates with and without a pace', () => {
    const dates = (output) => output.slice(output.indexOf('### Dates'));
    const fast = text({ ...named, then: side(1), now: side(9) });
    assert.strictEqual(dates(fast), dates(text({ reason: 'none' })));
  });

  it('says before the pace that the windows cannot be compared, with the numbers', () => {
    const now = side(4, { types: { fix: 8 }, contributors: 9 });
    const lines = text({ ...named, then: side(2), now }).split('\n');
    const warning = lines.indexOf(
      'Not comparable: work types overlap 25% (rule: 60% or more); contributors 4 to 9, a change of 56% of the larger team (rule: 50% or less). The pace below is shown, not used.'
    );
    assert.ok(warning > 0, 'report has no "Not comparable:" line');
    assert.match(lines[warning + 1], /^Pace: 100% \(/);
    assert.ok(
      lines.includes(
        'Work types then: feat 75%, fix 25%; now: fix 100%. Contributors then: 4; now: 9.'
      )
    );
    const same = text({ ...named, then: side(2), now: side(4) });
    assert.ok(!same.includes('Not comparable'));
  });

  it('says what the pace and its range mean, with both medians', () => {
    const output = text({ ...named, then: side(2), now: side(4) });
    has(
      output,
      'Pace is the change in a typical (median) week: 4 finished items a week now against 2 in the baseline. 0% means no change; 100% means twice as many. The range holds 90% of 10,000 resampled comparisons.'
    );
    const lines = output.split('\n');
    const pace = lines.findIndex((line) => line.startsWith('Pace: 100% ('));
    assert.match(lines[pace + 1], /^Pace is the change in a typical/);
    // With no upper limit some comparisons had no ratio: no 90% claim, and
    // the line says how many had one and why the others did not.
    const then = side(1, { weekly: [0, 0, 1, 1, 1] });
    const open = text({ ...named, then, now: side(3) });
    const { resamples } = paceOf({
      baseline: then.weekly,
      current: side(3).weekly,
    });
    assert.ok(resamples < RESAMPLES, 'every comparison had a ratio');
    has(
      open,
      `Pace is the change in a typical (median) week: 3 finished items a week now against 1 in the baseline. 0% means no change; 100% means twice as many. The range starts at the 5th percentile of the ${resamples.toLocaleString('en-US')} of 10,000 resampled comparisons that had a ratio. In the other ${(RESAMPLES - resamples).toLocaleString('en-US')} the baseline median was 0, so there is no upper limit.`
    );
  });

  it('shows no pace until the work of the baseline is named', () => {
    const output = text({ label: named.label, then: side(2), now: side(4) });
    has(output, df.UNNAMED_BASELINE);
    has(
      output,
      'Name it with --baseline-work. Titles in the baseline: Pay by card; Basket.'
    );
    assert.ok(!output.includes('Pace: 100%') && output.includes('Baseline ('));
  });

  it('says why there is no pace', () => {
    const zero = text({ ...named, then: side(0), now: side(4) });
    has(zero, 'Pace: not worked out: the baseline median is 0 items a week.');
    const none = text({ reason: 'There are no items.' });
    has(none, df.NO_PACE);
    has(none, 'There are no items.');
  });
});

describe('command line', () => {
  const script = fileURLToPath(
    new URL('../delivery-forecast.mjs', import.meta.url)
  );
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args.split(' ').filter(Boolean)], {
      encoding: 'utf8',
    });
  const W = '--weekly 4,6,5,7,3';
  const START = '--start 2026-12-21';

  it('prints the rates and the dates for pasted weekly numbers', () => {
    const { status, stdout } = run(
      `--weekly ${STEADY} --scope login:10-10 --scope billing:5-5 ${START} --seed 3`
    );
    assert.strictEqual(status, 0);
    assert.match(stdout, /^Source: pasted weekly numbers, 10 whole weeks\./m);
    assert.match(stdout, /trials, seed 3\./);
    assert.match(stdout, /^\| All features \| 2027-01-11 \(3 weeks\) \|/m);
    assert.ok(stdout.includes(df.WEEKLY_ONLY), stdout);
  });

  it('exits 0 with NO_VELOCITY under 5 weeks, and with no --scope', () => {
    const few = run('--weekly 4,6,5,7');
    assert.strictEqual(few.status, 0);
    assert.ok(few.stdout.includes(df.NO_VELOCITY));
    assert.match(run(W).stdout, /^No dates: no scope was given\.$/m);
  });

  for (const [args, message] of [
    ['--nope', 'unknown argument: --nope'],
    ['', 'give the history: --weekly, --items or --history'],
    ['--weekly 4,x,5', '--weekly needs whole numbers'],
    [`${W} --weekly 1,2,3`, 'given twice: --weekly'],
    [`${W} --scope a:1-2 ${START} ${START}`, 'given twice: --start'],
    [`${W} --seed 1 --seed 2`, 'given twice: --seed'],
    [`${W} --pace 100`, 'unknown argument: --pace'],
    [`${W} --units 12`, 'unknown argument: --units'],
    [`${W} --scope login:12 ${START}`, '--scope needs name:low-high'],
    [`${W} --scope login:9-3 ${START}`, 'scope "login" must be whole numbers'],
    [`${W} --scope login:8-12`, '--scope and --start go together'],
    [`${W} ${START}`, '--scope and --start go together'],
    [`${W} --scope a:1-2 --start today`, 'not a date (YYYY-MM-DD): today'],
    [`${W} --scope a:1-2 ${START} --seed x`, '--seed needs a whole number'],
  ])
    it(`exits 2 for "${args}"`, () => {
      const { status, stdout, stderr } = run(args);
      assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, '']);
      assert.ok(stderr.includes(message), stderr);
    });

  it('is a stack tool', () => {
    const pkg = new URL('../../package.json', import.meta.url);
    const { tools } = JSON.parse(fs.readFileSync(pkg, 'utf8')).rtk;
    const command = 'node scripts/delivery-forecast.mjs';
    assert.strictEqual(tools['delivery-forecast'], command);
  });
});

describe('command line: a hand-over file of finished items', () => {
  const script = fileURLToPath(
    new URL('../delivery-forecast.mjs', import.meta.url)
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-forecast-'));
  after(() => fs.rmSync(dir, { recursive: true }));
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  // 24 weeks from Monday 2026-06-01: 8 fast, 8 slow, 8 fast.
  const counts = [4, 6, 4, 6, 4, 6, 4, 6, 1, 2, 1, 2, 1, 2, 1, 2];
  const weekly = [...counts, ...counts.slice(0, 8)];
  const rows = weekly.flatMap((count, week) =>
    Array.from({ length: count }, (_, n) => {
      // Tuesdays, but the first item on Monday 06-01: the first week is whole.
      const day = week || n ? 2 + 7 * week : 1;
      const done = new Date(Date.UTC(2026, 5, day)).toISOString();
      const who = n % 2 ? 'ana' : 'ana;ben';
      return `W${week}-${n},Item ${week}.${n},${n % 3 ? 'feat' : 'fix'},${done},${who}`;
    })
  );
  const file = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const header = 'id,title,type,done,assignees';
  const items = file('items.csv', [header, ...rows].join('\n'));
  const base = ['--items', items, '--as-of', '2026-11-16'];
  const job = ['--scope', 'login:10-20', '--start', '2026-11-16'];

  it('counts the weeks, finds the slowest period and asks for its name', () => {
    const { status, stdout, stderr } = run([...base, ...job]);
    assert.strictEqual(status, 0, stderr);
    for (const line of [
      'Source: hand-over file items.csv, 92 finished items, 24 whole weeks from 2026-06-01 to 2026-11-15. Unit: finished items a week.',
      'Baseline (our slowest period): 2026-07-20 to 2026-09-13, 16 finished items.',
      'Current: 2026-09-21 to 2026-11-15, 40 finished items.',
      df.UNNAMED_BASELINE,
    ])
      assert.ok(stdout.split('\n').includes(line), `${line}\n---\n${stdout}`);
    assert.match(
      stdout,
      /^Name it with --baseline-work\. Titles in the baseline: Item 7\.0; .* \(10 of 16\)\.$/m
    );
    assert.match(stdout, /^Method: simulation, 10000 trials, seed \d+\./m);
    assert.ok(!stdout.includes('Pace: 233%'));
  });

  it('prints the pace once the work of the baseline is named', () => {
    const named = [...base, '--baseline-work', 'the checkout rebuild'];
    const { stdout } = run(named);
    assert.match(
      stdout,
      /^Work the baseline covered: the checkout rebuild\.$/m
    );
    assert.match(
      stdout,
      /^Pace: 233% \(\d+% to \d+%\) against our slowest period\. /m
    );
    assert.match(
      stdout,
      /^Work types then: .*Contributors then: 2; now: 2\.$/m
    );
  });

  it('reads JSON, takes a named done column, and says why there is no baseline', () => {
    const list = file(
      'few.json',
      JSON.stringify(
        rows.slice(0, 40).map((row) => ({ closed: row.split(',')[3] }))
      )
    );
    const { stdout, stderr } = run([
      '--items',
      list,
      '--as-of',
      '2026-07-27',
      '--done-column',
      'closed',
    ]);
    assert.match(
      stdout,
      /^Source: hand-over file few\.json, 40 finished items, /m,
      stderr
    );
    assert.ok(stdout.includes(df.NO_PACE), stdout);
    assert.match(
      stdout,
      /^no baseline: fewer than 16 whole weeks of history$/m
    );
  });

  it('takes the weeks before a given cutoff as the baseline', () => {
    const args = [...base, '--cutoff', '2026-07-27', '--baseline-work', 'x'];
    const { stdout, stderr } = run(args);
    for (const line of [
      'Baseline (the period before agent-assisted work): 2026-06-01 to 2026-07-26, 40 finished items.',
      'Current: 2026-09-21 to 2026-11-15, 40 finished items.',
    ])
      assert.ok(
        stdout.split('\n').includes(line),
        `${line}\n${stdout}${stderr}`
      );
    assert.match(
      stdout,
      /^Pace: 0% \(.* against the period before agent-assisted work\. /m
    );
    const early = run([...base, '--cutoff', '2026-06-20']).stdout;
    assert.match(
      early,
      /^no baseline: fewer than 5 whole weeks before the cutoff$/m
    );
  });

  it('reports matched past items, and says when they are too few', () => {
    const started = rows.map((row) => {
      const done = row.split(',')[3];
      return `${row},${new Date(Date.parse(done) - 864e5).toISOString()}`;
    });
    const timed = file(
      'timed.csv',
      [`${header},started`, ...started].join('\n')
    );
    const nine = 'W0-0,W0-1,W0-2,W0-3,W1-0,W1-1,W1-2,W1-3,W1-4';
    const args = ['--match', `login:${nine}`, '--match', 'pay:W0-0,W2-0'];
    args.push('--match', 'one:W2-0');
    const { stdout, stderr } = run([
      '--items',
      timed,
      '--as-of',
      '2026-11-16',
      ...args,
    ]);
    for (const line of [
      '### Matched past items',
      '- login: based on 9 similar completed items, dated 2026-06-01 to 2026-06-09. Working days from start to done: typical 1, slow end 1 (9 items with a start date).',
      '- pay: based on 2 similar completed items, dated 2026-06-01 to 2026-06-16: too few to rely on.',
      '- one: based on 1 similar completed item, dated 2026-06-16 to 2026-06-16: too few to rely on.',
      'Typical is the median of those working days; slow end is the 85th percentile: at least 85 of every 100 matched items with a start date took that long or less.',
      df.MATCH_NOTE,
    ])
      assert.ok(
        stdout.split('\n').includes(line),
        `${line}\n${stdout}${stderr}`
      );
    assert.strictEqual(df.MIN_MATCHED, 9);
    const bare = run([...base, '--match', `login:${nine}`]).stdout;
    assert.match(
      bare,
      /dated 2026-06-01 to 2026-06-09\. No working days: no matched item has a start date\.$/m
    );
    assert.ok(!bare.includes('slow end is'));
    assert.ok(!run(base).stdout.includes('### Matched past items'));
  });

  it('counts one person once, however the name is written', () => {
    // The same two people, written one way in the baseline and other ways now.
    const renamed = rows.map((row) => {
      const cells = row.split(',');
      const week = Number(cells[0].slice(1, cells[0].indexOf('-')));
      cells[4] = week < 16 ? 'Ana;Ben' : 'ana; BEN ;Ａｎａ;ben  ';
      return cells.join(',');
    });
    const named = file('names.csv', [header, ...renamed].join('\n'));
    const { stdout } = run([
      ...['--items', named, '--as-of', '2026-11-16'],
      ...['--baseline-work', 'the checkout rebuild'],
    ]);
    assert.match(stdout, /Contributors then: 2; now: 2\./, stdout);
    assert.doesNotMatch(stdout, /were not in the baseline/);
  });

  it('gives a slow end that at least 85 of every 100 matched items took or less', () => {
    // Ten matched items, done on Tuesdays, that took 0.1 to 1 working day: an
    // interpolated 85th percentile falls between two of them, and only 8 of
    // 10 are at or under it.
    const ten = rows.slice(1, 11).map((row, k) => {
      const done = Date.parse(row.split(',')[3]);
      return `${row},${new Date(done - (k + 1) * 864e4).toISOString()}`;
    });
    const timed = file('ten.csv', [`${header},started`, ...ten].join('\n'));
    const ids = ten.map((row) => row.split(',')[0]).join(',');
    const { stdout } = run([
      ...['--items', timed, '--as-of', '2026-06-21', '--match', `a:${ids}`],
    ]);
    const days = ten.map((row) => {
      const [, , , done, , started] = row.split(',');
      return workingDays(Date.parse(started), Date.parse(done));
    });
    const slow = Number(/slow end ([\d.]+)/.exec(stdout)?.[1]);
    assert.ok(days.includes(slow), `slow end ${slow} is no item's days`);
    const under = days.filter((d) => d <= slow).length;
    assert.ok(under / days.length >= 0.85, `only ${under} of 10 took ${slow}`);
    const meaning =
      'Typical is the median of those working days; slow end is the 85th percentile: at least 85 of every 100 matched items with a start date took that long or less.';
    assert.ok(stdout.split('\n').includes(meaning), stdout);
  });

  it('rounds the slow end up, so the rounding loses no item', () => {
    // Ten matched items of 1 to 8, 20.5 and 23 hours: the 9th is 0.8542 days,
    // which two decimals round down to 0.85, under that item.
    const hours = [1, 2, 3, 4, 5, 6, 7, 8, 20.5, 23];
    const ten = rows.slice(1, 11).map((row, k) => {
      const done = Date.parse(row.split(',')[3]);
      return `${row},${new Date(done - hours[k] * 36e5).toISOString()}`;
    });
    const timed = file('hours.csv', [`${header},started`, ...ten].join('\n'));
    const ids = ten.map((row) => row.split(',')[0]).join(',');
    const { stdout } = run([
      ...['--items', timed, '--as-of', '2026-06-21', '--match', `a:${ids}`],
    ]);
    assert.match(stdout, /slow end 0\.86 \(/, stdout);
  });

  it('gives working days only from 9 matched items with a start date', () => {
    // Ten matched items, two of them with a start date.
    const ten = rows.slice(1, 11).map((row, k) => {
      const done = Date.parse(row.split(',')[3]);
      return `${row},${k < 2 ? new Date(done - 864e5).toISOString() : ''}`;
    });
    const some = file('some.csv', [`${header},started`, ...ten].join('\n'));
    const ids = ten.map((row) => row.split(',')[0]).join(',');
    const { stdout } = run([
      ...['--items', some, '--as-of', '2026-06-21', '--match', `a:${ids}`],
    ]);
    assert.match(
      stdout,
      /2026-06-16\. No working days: only 2 matched items have a start date, too few to rely on\.$/m,
      stdout
    );
    assert.ok(!stdout.includes('slow end'), stdout);
  });

  it('stops at 8 empty weeks at either end of the history, a wrong date', () => {
    const late = run(['--items', items, '--as-of', '2027-11-16']);
    assert.strictEqual(late.status, 2, late.stdout);
    assert.match(
      late.stderr,
      /^the last 52 whole weeks of the history, 2026-11-16 to 2027-11-14, have nothing finished: check --as-of and the done dates$/m
    );
    // 7 empty weeks at the end are still a history.
    const seven = run(['--items', items, '--as-of', '2027-01-03']);
    assert.strictEqual(seven.status, 0, seven.stderr);
    assert.strictEqual(df.MAX_EMPTY_END_WEEKS, 8);
    const early = file(
      'early.csv',
      [header, 'X-1,Old,feat,2025-06-02,ana', ...rows].join('\n')
    );
    const first = run(['--items', early, '--as-of', '2026-11-16']);
    assert.strictEqual(first.status, 2, first.stdout);
    assert.match(
      first.stderr,
      /^the 51 whole weeks after the first week of the history, 2025-06-09 to 2026-05-31, have nothing finished: check the done dates$/m
    );
  });

  it('stops at 8 empty weeks at the start, an early item on any weekday', () => {
    // A Wednesday: its part week is left out, so the history starts empty.
    const early = file(
      'early-wed.csv',
      [header, 'X-1,Old,feat,2025-06-04,ana', ...rows].join('\n')
    );
    const r = run(['--items', early, '--as-of', '2026-11-16']);
    assert.strictEqual(r.status, 2, r.stdout);
    assert.match(
      r.stderr,
      /^the first 51 whole weeks of the history, 2025-06-09 to 2026-05-31, have nothing finished: check the done dates$/m
    );
  });

  it('trims the names and ids of --scope and --match', () => {
    const twice = run([...base, ...job, '--scope', 'login :1-2']);
    assert.strictEqual(twice.status, 2);
    assert.match(twice.stderr, /^the feature "login" is given twice$/m);
    // A slice-set title with spaces after it names the same feature.
    const valid = fs.readFileSync(
      new URL('./fixtures/slice-set-valid.md', import.meta.url),
      'utf8'
    );
    const titled = file(
      'titled.md',
      valid.replace(/^.*\n/, '# Slice set: login  \n')
    );
    const both = run([...base, ...job, '--slice-set', titled]);
    assert.match(both.stderr, /^the feature "login" is given twice$/m);
    const spaced = run([...base, ...job, '--match', ' login : W0-0, W0-1 ']);
    assert.strictEqual(spaced.status, 0, spaced.stderr);
    assert.match(
      spaced.stdout,
      /^- login: based on 2 similar completed items, /m
    );
  });

  it('refuses a --start before the first day of the history', () => {
    const r = run([...base, '--scope', 'login:10-20', '--start', '2026-05-31']);
    assert.strictEqual(r.status, 2, r.stdout);
    assert.match(
      r.stderr,
      /^--start 2026-05-31 is before the first day of the history, 2026-06-01$/m
    );
  });

  it('counts the as-of day as the last day of the history', () => {
    const source = (name, asOf) =>
      run(['--items', name, '--as-of', asOf]).stdout.split('\n')[2];
    // 2026-11-15 is a Sunday: the week from 11-09 is whole.
    assert.strictEqual(
      source(items, '2026-11-15'),
      'Source: hand-over file items.csv, 92 finished items, 24 whole weeks from 2026-06-01 to 2026-11-15. Unit: finished items a week.'
    );
    // On the Saturday it is a part week: its 6 items are not counted.
    assert.strictEqual(
      source(items, '2026-11-14'),
      'Source: hand-over file items.csv, 86 finished items, 23 whole weeks from 2026-06-01 to 2026-11-08. 6 more items fall outside these weeks and are not counted. Unit: finished items a week.'
    );
  });

  it('does not count a first week that the history starts in the middle of', () => {
    // Without the item of Monday 06-01 the history starts on a Tuesday.
    const late = file('late.csv', [header, ...rows.slice(1)].join('\n'));
    const { stdout } = run(['--items', late, '--as-of', '2026-11-15']);
    assert.strictEqual(
      stdout.split('\n')[2],
      'Source: hand-over file late.csv, 88 finished items, 23 whole weeks from 2026-06-08 to 2026-11-15. 3 more items fall outside these weeks and are not counted. Unit: finished items a week.'
    );
    const one = file('one.csv', 'done\n2026-06-03\n');
    const short = run(['--items', one, '--as-of', '2026-06-05']);
    assert.strictEqual(short.status, 0, short.stderr);
    assert.match(
      short.stdout,
      /^Source: hand-over file one\.csv, 0 finished items, 0 whole weeks\. 1 more item falls outside these weeks and is not counted\. Unit: /m
    );
    assert.match(short.stdout, /^no baseline: the history has no whole week$/m);
  });

  it('reads a hand-over of 200,000 items', () => {
    const days = Array.from({ length: 140 }, (_, n) =>
      new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10)
    );
    const many = Array.from({ length: 200000 }, (_, n) => days[n % 140]);
    const big = file('big.csv', ['done', ...many].join('\n'));
    const { status, stdout, stderr } = run([
      '--items',
      big,
      '--as-of',
      '2026-10-18',
    ]);
    assert.strictEqual(status, 0, stderr.slice(0, 300));
    assert.match(
      stdout,
      /^Source: hand-over file big\.csv, 200000 finished items, 20 whole weeks /m
    );
  });

  it('says so when the same number of other people did the current work', () => {
    // From week 16 on, the two people are cy and dee.
    const swapped = rows.map((row) =>
      Number(/^W(\d+)-/.exec(row)[1]) < 16
        ? row
        : row.replace(/ana;ben$/, 'cy;dee').replace(/ana$/, 'cy')
    );
    const other = file('other.csv', [header, ...swapped].join('\n'));
    const { stdout } = run([
      '--items',
      other,
      '--as-of',
      '2026-11-15',
      '--baseline-work',
      'the shop',
    ]);
    const lines = stdout.split('\n');
    const warning = lines.indexOf(
      'Not comparable: 2 of 2 current contributors were not in the baseline (rule: 50% or fewer). The pace below is shown, not used.'
    );
    assert.ok(warning > 0, stdout);
    assert.match(lines[warning + 1], /^Pace: /);
    assert.ok(!/\bcy\b|\bdee\b/.test(stdout), 'a name is printed');
  });

  it('gives no pace when the items name no assignees', () => {
    const bare = file(
      'bare.csv',
      ['done', ...rows.map((row) => row.split(',')[3])].join('\n')
    );
    const { stdout } = run(['--items', bare, '--as-of', '2026-11-16']);
    assert.ok(stdout.split('\n').includes(df.NO_ASSIGNEES), stdout);
  });

  for (const [name, args, message] of [
    [
      'a cutoff with weekly numbers',
      ['--weekly', '1,2,3', '--cutoff', '2026-07-27'],
      '--cutoff goes with --items',
    ],
    [
      'a cutoff before the history',
      [...base, '--cutoff', '2025-01-01'],
      '--cutoff is outside the history: 2026-06-01 to 2026-11-15',
    ],
    [
      'a cutoff after the history',
      [...base, '--cutoff', '2026-11-30'],
      '--cutoff is outside the history',
    ],
    [
      'a cutoff that is no day',
      [...base, '--cutoff', 'spring'],
      'not a date (YYYY-MM-DD): spring',
    ],
    [
      'a match with weekly numbers',
      ['--weekly', '1,2,3', '--match', 'a:W0-0'],
      '--match goes with --items or --history',
    ],
    [
      'a match with no ids',
      [...base, '--match', 'login'],
      '--match needs name:id,id, such as login:A-1,A-7',
    ],
    [
      'a match with an unknown id',
      [...base, '--match', 'login:W0-0,X-9'],
      '--match login: no finished item has the id "X-9"',
    ],
    [
      'a match with an id twice',
      [...base, '--match', 'login:W0-0,W0-0'],
      '--match login: the id "W0-0" is given twice',
    ],
    [
      'both sources',
      [...base, '--weekly', '1,2,3'],
      'give one history only: --weekly, --items or --history',
    ],
    [
      'no as-of day',
      ['--items', items],
      '--items needs --as-of: the day the hand-over was written',
    ],
    [
      'as-of with weekly numbers',
      ['--weekly', '1,2,3', '--as-of', '2026-11-16'],
      '--as-of goes with --items',
    ],
    [
      'a name with weekly numbers',
      ['--weekly', '1,2,3', '--baseline-work', 'x'],
      '--baseline-work goes with --items',
    ],
    [
      'a file that is not there',
      ['--items', path.join(dir, 'none.csv'), '--as-of', '2026-11-16'],
      'cannot read the hand-over file: none.csv',
    ],
    [
      'a file of another kind',
      ['--items', file('items.txt', 'x'), '--as-of', '2026-11-16'],
      'the hand-over file must end in .csv or .json',
    ],
    [
      'an item done after the as-of day',
      [...base.slice(0, 3), '2026-11-01'],
      'an item was done after --as-of',
    ],
    [
      'a bad row',
      ['--items', file('bad.csv', 'done\nsoon\n'), '--as-of', '2026-11-16'],
      'row 1: done is not a date',
    ],
  ])
    it(`exits 2 for ${name}`, () => {
      const { status, stdout, stderr } = run(args);
      assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, '']);
      assert.ok(stderr.includes(message), stderr);
    });
});

describe('command line: scope from slice-set files', () => {
  const script = fileURLToPath(
    new URL('../delivery-forecast.mjs', import.meta.url)
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-forecast-'));
  after(() => fs.rmSync(dir, { recursive: true }));
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const file = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const set = (title, slices) =>
    [`# Slice set: ${title}`, '', '## Slice Ledger', '']
      .concat(Array.from({ length: slices }, (_, i) => `# Slice ${i + 1}\n`))
      .join('\n');
  const login = file('login.md', set('Login with a code', 4));
  const pay = file('pay.md', set('Pay by card', 3));
  const base = ['--weekly', `${STEADY}`, '--start', '2026-12-21'];

  it('counts the slices: low is the count, high is the count times 1.5', () => {
    const args = [
      '--slice-set',
      login,
      '--scope',
      'search:2-9',
      '--slice-set',
      pay,
    ];
    const { stdout, stderr } = run([...base, ...args]);
    for (const line of [
      '| Login with a code | 4 | 6 | 4 slices in login.md, times 1 to 1.5 |',
      '| search | 2 | 9 | stated |',
      '| Pay by card | 3 | 5 | 3 slices in pay.md, times 1 to 1.5 |',
    ])
      assert.ok(
        stdout.split('\n').includes(line),
        `${line}\n${stdout}${stderr}`
      );
    assert.strictEqual(df.GROWTH, 1.5);
  });

  it('takes another growth factor from 1 to 2', () => {
    const { stdout } = run([...base, '--slice-set', login, '--growth', '2']);
    assert.match(
      stdout,
      /^\| Login with a code \| 4 \| 8 \| 4 slices in login\.md, times 1 to 2 \|$/m
    );
  });

  for (const [name, args, message] of [
    [
      'a growth under 1',
      ['--slice-set', login, '--growth', '0.5'],
      '--growth needs a number from 1 to 2',
    ],
    [
      'a growth over 2',
      ['--slice-set', login, '--growth', '3'],
      '--growth needs a number from 1 to 2',
    ],
    [
      'a growth with no slice-set',
      ['--scope', 'a:1-2', '--growth', '2'],
      '--growth goes with --slice-set',
    ],
    [
      'a file that is no slice-set',
      ['--slice-set', file('story.md', '# Story\n')],
      'story.md is not a slice-set: it must start with "# Slice set: "',
    ],
    [
      'a slice-set with no slice',
      ['--slice-set', file('none.md', set('Empty', 0))],
      'none.md has no slices',
    ],
    [
      'a file that is not there',
      ['--slice-set', path.join(dir, 'gone.md')],
      'cannot read the slice-set file: gone.md',
    ],
  ])
    it(`exits 2 for ${name}`, () => {
      const { status, stdout, stderr } = run([...base, ...args]);
      assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, '']);
      assert.ok(stderr.includes(message), stderr);
    });
});

describe('command line: merged history of a repository', () => {
  const script = fileURLToPath(
    new URL('../delivery-forecast.mjs', import.meta.url)
  );
  // A stand-in for git that prints recorded output: no repository, no commit.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-forecast-git-'));
  after(() => fs.rmSync(bin, { recursive: true }));
  const counts = [4, 6, 4, 6, 4, 6, 4, 6, 1, 2, 1, 2, 1, 2, 1, 2];
  const merges = [...counts, ...counts.slice(0, 8)].flatMap((count, week) =>
    Array.from({ length: count }, (_, n) => {
      // Tuesdays, but the first merge on Monday 06-01.
      const day = week || n ? 2 + 7 * week : 1;
      const at = new Date(Date.UTC(2026, 5, day)).toISOString();
      const subject = `Merge pull request #${week * 10 + n} from team/item-${week}-${n}`;
      return [`sha${week}x${n}`, at, subject, `feat: Item ${week}.${n}`].join(
        '\x1f'
      );
    })
  );
  fs.writeFileSync(path.join(bin, 'merges'), merges.join('\x1e'));
  fs.writeFileSync(path.join(bin, 'none'), '');
  fs.writeFileSync(
    path.join(bin, 'git'),
    [
      '#!/bin/sh',
      'case "$*" in',
      '  *--merges*) cat "$(dirname "$0")/$FAKE_MERGES" ;;',
      '  *"remote get-url"*) [ -n "$FAKE_ORIGIN" ] && echo "$FAKE_ORIGIN" || exit 1 ;;',
      '  *--reverse*) printf \'2026-06-01T10:00:00+00:00\\037%s\\n\' "$FAKE_AUTHOR" ;;',
      "  *diff*) printf 'a.js\\nb.js\\n' ;;",
      '  *) exit 1 ;;',
      'esac',
      '',
    ].join('\n'),
    { mode: 0o755 }
  );
  // A stand-in for gh: signed in, and every page of a search is full with
  // one more page to come, so the search runs into GitHub's limit.
  const node = {
    number: 1,
    title: 'feat: x',
    mergedAt: '2026-11-03T10:00:00Z',
  };
  const page = {
    pageInfo: { hasNextPage: true, endCursor: 'next' },
    nodes: Array(100).fill({ ...node, createdAt: node.mergedAt }),
  };
  fs.writeFileSync(
    path.join(bin, 'page.json'),
    JSON.stringify({ data: { search: page } })
  );
  // GitHub may also end the list early while it found more than it listed.
  const short = {
    issueCount: 1500,
    pageInfo: { hasNextPage: false, endCursor: null },
    nodes: page.nodes,
  };
  fs.writeFileSync(
    path.join(bin, 'short.json'),
    JSON.stringify({ data: { search: short } })
  );
  // It writes down what it was asked, and answers with $FAKE_PAGE.
  fs.writeFileSync(
    path.join(bin, 'gh'),
    '#!/bin/sh\n[ "$1" = auth ] && exit 0\necho "$*" >> "$(dirname "$0")/gh.log"\ncat "$(dirname "$0")/${FAKE_PAGE:-page.json}"\n',
    { mode: 0o755 }
  );
  const run = (args, recorded = 'merges', more = {}) =>
    spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:/bin:/usr/bin`,
        FAKE_MERGES: recorded,
        FAKE_AUTHOR: 'ana',
        ...more,
      },
    });
  const base = ['--history', bin, '--as-of', '2026-11-16'];

  it('counts the merged changes per week and finds the baseline', () => {
    const { status, stdout, stderr } = run([...base, '--cutoff', '2026-07-27']);
    assert.strictEqual(status, 0, stderr);
    for (const line of [
      'Source: git merge commits, 92 merged changes, 24 whole weeks from 2026-06-01 to 2026-11-15. Unit: finished items a week.',
      'Baseline (the period before agent-assisted work): 2026-06-01 to 2026-07-26, 40 finished items.',
    ])
      assert.ok(stdout.split('\n').includes(line), `${line}\n${stdout}`);
    assert.match(stdout, /Titles in the baseline: feat: Item 0\.0; /);
  });

  it('stops when GitHub cuts the list of pull requests short', () => {
    const FAKE_ORIGIN = 'https://github.com/team/shop.git';
    const { status, stdout, stderr } = run(base, 'merges', { FAKE_ORIGIN });
    assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, ''], stderr);
    assert.ok(
      stderr.includes(
        'GitHub lists at most 1000 merged pull requests for one search, and this repository has more in the 52 weeks up to --as-of. Pass the finished items with --items, or the weekly counts with --weekly.'
      ),
      stderr
    );
    assert.ok(!stderr.includes('--window-days'), stderr);
  });

  it('asks GitHub for the 52 weeks up to --as-of and no later', () => {
    const FAKE_ORIGIN = 'https://github.com/team/shop.git';
    fs.rmSync(path.join(bin, 'gh.log'), { force: true });
    const more = { FAKE_ORIGIN, FAKE_PAGE: 'short.json' };
    const { status, stderr } = run(base, 'merges', more);
    assert.strictEqual(status, df.EXIT_USAGE, stderr);
    assert.match(stderr, /GitHub lists at most 1000 merged pull requests/);
    const asked = fs.readFileSync(path.join(bin, 'gh.log'), 'utf8');
    assert.ok(asked.includes('merged:2025-11-18..2026-11-16'), asked);
  });

  it('counts a merged change with no author for no contributor', () => {
    const { stdout } = run(base, 'merges', { FAKE_AUTHOR: '' });
    const lines = stdout.split('\n');
    assert.strictEqual(
      lines[3],
      '92 merged changes name no author; they count for no contributor.'
    );
    assert.ok(lines.includes(df.NO_ASSIGNEES), stdout);
    assert.ok(!run(base).stdout.includes('name no author'));
    // One such change is written in the singular.
    fs.writeFileSync(path.join(bin, 'one'), merges[0]);
    // Its history ends with its week: more empty weeks would be a wrong date.
    const near = ['--history', bin, '--as-of', '2026-06-07'];
    const one = run(near, 'one', { FAKE_AUTHOR: '' }).stdout;
    assert.ok(
      one.includes(
        '1 merged change names no author; it counts for no contributor.'
      ),
      one
    );
  });

  it('leaves out what was merged after the as-of day', () => {
    const { stdout } = run(['--history', bin, '--as-of', '2026-07-27']);
    assert.match(
      stdout,
      /^Source: git merge commits, 40 merged changes, 8 whole weeks /m
    );
  });

  for (const [name, args, recorded, message] of [
    [
      'no merged change',
      base,
      'none',
      'no merged changes found: pass the finished items with --items',
    ],
    [
      'no as-of day',
      ['--history', bin],
      'merges',
      '--history needs --as-of: the last day of the history',
    ],
    [
      'two histories',
      [...base, '--weekly', '1,2,3'],
      'merges',
      'give one history only: --weekly, --items or --history',
    ],
    [
      'a done column',
      [...base, '--done-column', 'x'],
      'merges',
      '--done-column goes with --items',
    ],
  ])
    it(`exits 2 for ${name}`, () => {
      const { status, stdout, stderr } = run(args, recorded);
      assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, '']);
      assert.ok(stderr.includes(message), stderr);
    });
});

describe('command line: every argument is checked before anything runs', () => {
  const script = fileURLToPath(
    new URL('../delivery-forecast.mjs', import.meta.url)
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-forecast-args-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const items = path.join(dir, 'items.csv');
  // 20 whole weeks from Monday 2026-06-01, 2 items a week; one has no id.
  const rows = Array.from({ length: 40 }, (_, n) => {
    // Tuesdays, but the first item on Monday 06-01.
    const done = new Date(Date.UTC(2026, 5, n ? 2 + 7 * Math.floor(n / 2) : 1));
    return `${n ? `A-${n}` : ''},feat: item ${n},${done.toISOString().slice(0, 10)},ana`;
  });
  fs.writeFileSync(items, ['id,title,done,assignees', ...rows].join('\n'));
  const set = path.join(dir, 'login.md');
  fs.writeFileSync(set, '# Slice set: login\n\n# Slice 1\n');
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const W = ['--weekly', '4,6,5,7,3'];
  const base = ['--items', items, '--as-of', '2026-10-19'];
  const scoped = [...base, '--start', '2026-10-19', '--scope', 'login:1-2'];

  for (const [name, args, message] of [
    ['a flag in place of a value', [...W, '--items'], '--items needs a value'],
    [
      'a flag that eats the next flag',
      [...base, '--baseline-work', '--cutoff', '2026-08-03'],
      '--baseline-work needs a value',
    ],
    ['an empty value', [...W, '--start', ''], '--start needs a value'],
    [
      'a baseline name of spaces',
      [...base, '--baseline-work', '  '],
      '--baseline-work needs a name',
    ],
    ['a seed with no scope', [...W, '--seed', '99999999999'], 'seed must be'],
    [
      'a match that ends in a comma',
      [...base, '--match', 'login:A-1,'],
      '--match needs name:id,id',
    ],
    [
      'a match name given twice',
      [...base, '--match', 'login:A-1', '--match', 'login:A-2'],
      '--match login is given twice',
    ],
    [
      'a match that is not a feature',
      [...scoped, '--match', 'billing:A-1'],
      '--match billing: no feature has that name (login)',
    ],
    [
      'a scope name of spaces',
      [...W, '--start', '2026-10-19', '--scope', ' :1-2'],
      '--scope needs name:low-high',
    ],
    [
      'a feature given twice',
      [...scoped, '--scope', 'login:3-4'],
      'the feature "login" is given twice',
    ],
    [
      'a slice-set file given twice',
      [...W, '--start', '2026-10-19', '--slice-set', set, '--slice-set', set],
      'the slice-set file login.md is given twice',
    ],
    [
      'a scope above the limit',
      [...W, '--start', '2026-10-19', '--scope', 'login:1-10001'],
      'scope "login" is above the limit of 10000 items',
    ],
    [
      'a cutoff on the day after the history',
      [...base, '--cutoff', '2026-10-19'],
      '--cutoff is outside the history: 2026-06-01 to 2026-10-18',
    ],
  ])
    it(`exits 2 for ${name}`, () => {
      const { status, stdout, stderr } = run(args);
      assert.deepStrictEqual([status, stdout], [df.EXIT_USAGE, ''], stderr);
      assert.ok(stderr.includes(message), stderr);
    });

  it('matches no item that has no id', () => {
    const { status, stderr } = run([...base, '--match', 'login:,A-1']);
    assert.strictEqual(status, df.EXIT_USAGE);
    assert.ok(stderr.includes('--match needs name:id,id'), stderr);
  });

  it('reports a match before any scope is known', () => {
    const { status, stdout } = run([...base, '--match', 'login:A-1,A-2']);
    assert.strictEqual(status, 0);
    assert.match(stdout, /^- login: based on 2 similar completed items/m);
  });
});
