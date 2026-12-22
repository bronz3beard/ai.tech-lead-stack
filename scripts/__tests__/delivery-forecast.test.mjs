import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as df from '../delivery-forecast.mjs';

const { forecast, pace, report, velocity, weeklyCounts } = df;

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
});

describe('pace: capacity x focus, clamped to 10-150, every factor labelled', () => {
  const ASSUMED = 'assumed 100%';
  for (const [input, pct, labels] of [
    [{}, 100, `${ASSUMED}, ${ASSUMED}`],
    [{ capacityPct: 80, focusPct: 70 }, 56, 'stated by user, stated by user'],
    [{ focusPct: 62, measured: ['focus'] }, 62, `${ASSUMED}, measured`],
    [{ capacityPct: 20, focusPct: 20 }, 10, 'stated by user, stated by user'],
    [{ capacityPct: 200 }, 150, `stated by user, ${ASSUMED}`],
    [{ capacityPct: 50, statedPct: 90 }, 90, 'stated by user'],
    [{ statedPct: 5 }, 10, 'stated by user'],
  ])
    it(JSON.stringify(input), () => {
      const result = pace(input);
      assert.strictEqual(result.pct, pct);
      assert.strictEqual(result.factors.map((f) => f.label).join(', '), labels);
    });

  it('keeps the factors and the unclamped product', () => {
    const { raw, factors } = pace({ capacityPct: 20, focusPct: 20 });
    assert.strictEqual(raw, 4);
    assert.deepStrictEqual(
      factors.map((f) => `${f.name} ${f.pct}`),
      ['capacity 20', 'focus 20']
    );
    assert.strictEqual(pace({ statedPct: 90 }).factors[0].name, 'pace');
  });
});

describe('forecast: weeks = ceil(units / (rate x pace)), dates in UTC', () => {
  const rates = { low: 3.6, typical: 5, high: 6.4 };
  const slow = { low: 0, typical: 2, high: 4 };
  const never = { low: 0, typical: 0, high: 0 };
  const dates = ({
    units = 4,
    start = '2026-12-21',
    pacePct = 100,
    v = rates,
  }) =>
    Object.values(forecast({ units, start, pacePct, velocity: v }))
      .map((d) => `${d.weeks} ${d.date}`)
      .join(', ');
  for (const [input, expected] of [
    // Over a year end.
    [{ units: 12 }, '2 2027-01-04, 3 2027-01-11, 4 2027-01-18'],
    [{ units: 12, pacePct: 56 }, '4 2027-01-18, 5 2027-01-25, 6 2027-02-01'],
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
    [{ pacePct: 5 }, /pace must be a whole number from 10 to 150: 5/],
    [{ pacePct: 151 }, /pace must be/],
    [{ start: '2026-02-30' }, /not a date \(YYYY-MM-DD\): 2026-02-30/],
    [{ start: '21/12/2026' }, /not a date/],
    [{ start: 20261221 }, /not a date/],
    [{ v: null }, /no velocity/],
  ])
    it(`rejects ${JSON.stringify(input)}`, () =>
      assert.throws(() => dates(input), message));
});

describe('report: both notices in every output, word for word', () => {
  const v = velocity([0, 0, 0, 10, 10, 10]);
  const job = { units: 4, start: '2026-12-21', pacePct: 10 };
  const full = report({ velocity: v, ...job });
  const none = report({ velocity: null, ...job });

  it('exports the fixed sentences', () => {
    for (const [name, text] of [
      [
        'PACE_NOTICE',
        'Pace: {n}%. This is an estimate, not a measurement. Work can be slower in practice.',
      ],
      [
        'FORECAST_NOTICE',
        'These dates are a forecast from past work. They are a range, not a commitment.',
      ],
      ['NO_LATEST', 'no latest date: in the slowest weeks nothing finished'],
    ])
      assert.strictEqual(df[name], text);
    assert.match(df.NO_VELOCITY, /^NO_VELOCITY: /);
  });

  for (const [name, text] of [
    ['a forecast', full],
    ['no amount of work', report({ velocity: v, pacePct: 100 })],
    ['no velocity', none],
  ])
    it(`prints both for ${name}`, () => {
      const lines = text.split('\n');
      assert.ok(
        lines.includes(
          df.PACE_NOTICE.replace('{n}', /Pace: (\d+)/.exec(text)[1])
        )
      );
      assert.ok(text.endsWith(`\n${df.FORECAST_NOTICE}\n`));
    });

  it('shows the rates, the pace and the three dates', () => {
    for (const line of [
      'Finished items a week, from 6 whole weeks: low 0, typical 5, high 10.',
      'Pace: 10%. This is an estimate, not a measurement. Work can be slower in practice.',
      '4 units of work, starting 2026-12-21:',
      '| Earliest | 4 | 2027-01-18 |',
      '| Likely | 8 | 2027-02-15 |',
      `| Latest | - | ${df.NO_LATEST} |`,
    ])
      assert.ok(full.split('\n').includes(line), `${line}\n---\n${full}`);
  });

  it('says NO_VELOCITY and gives no dates under 5 weeks', () => {
    assert.ok(none.includes(df.NO_VELOCITY) && !none.includes('| Earliest'));
  });

  it('rejects a bad pace even when there are no dates to work out', () => {
    assert.throws(
      () => report({ velocity: null, pacePct: 500 }),
      /pace must be/
    );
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
  const W = '--weekly 4,6,5,7,3 --pace 100';

  it('prints the rates and the dates for pasted weekly numbers', () => {
    const { status, stdout } = run(`${W} --units 12 --start 2026-12-21`);
    assert.strictEqual(status, 0);
    assert.match(stdout, /from 5 whole weeks: low 3.6, typical 5, high 6.4\./);
    assert.match(stdout, /\| Latest \| 4 \| 2027-01-18 \|/);
  });

  it('exits 0 with NO_VELOCITY under 5 weeks, and with no --units', () => {
    const few = run('--weekly 4,6,5,7 --pace 100');
    assert.strictEqual(few.status, 0);
    assert.ok(few.stdout.includes(df.NO_VELOCITY));
    assert.match(run(W).stdout, /^No dates: /m);
  });

  for (const [args, message] of [
    ['--nope', 'unknown argument: --nope'],
    ['', 'give the finished items per week: --weekly'],
    ['--weekly 4,x,5', '--weekly needs whole numbers'],
    ['--weekly 4,6,5,7,3', '--pace is required'],
    ['--weekly 4,6,5,7,3 --pace 9', 'pace must be a whole number from 10'],
    [`${W} --units -1`, '--units needs a whole number, 0 or more'],
    [`${W} --units 12`, '--units and --start go together'],
    [`${W} --start 2026-12-21`, '--units and --start go together'],
    [`${W} --units 12 --start today`, 'not a date (YYYY-MM-DD): today'],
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
