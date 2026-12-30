// Run: node --test scripts/__tests__/check-design-budgets.test.mjs
//
// The two reports are real ones of Lighthouse 13.9.1 (`--output=json`), cut to
// the fields the script reads and to some of the audits that do not apply.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(
  new URL('../check-design-budgets.mjs', import.meta.url)
);
const read = (name) =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/lighthouse-${name}.json`, import.meta.url))
  );
const LCP = 'largest-contentful-paint';
const day = (offset) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const EXCEPTION = {
  audit: 'image-alt',
  reason: 'The picture is replaced in March',
  approver: 'Sam',
  expires: day(30),
};

/** Runs the script in a project of its own; `budgets` is its optional file. */
function run({ report = read('pass'), budgets, args = ['report.json'] } = {}) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'design-budgets-'));
  const text = (value) =>
    typeof value === 'string' ? value : JSON.stringify(value);
  writeFileSync(path.join(cwd, 'report.json'), text(report));
  if (budgets !== undefined) {
    mkdirSync(path.join(cwd, 'docs'));
    writeFileSync(path.join(cwd, 'docs/design-budgets.json'), text(budgets));
  }
  const { status, stdout, stderr } = spawnSync('node', [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status, out: stdout + stderr };
}
/** The compliant report with one audit changed. */
const withAudit = (id, change) => {
  const report = read('pass');
  Object.assign(report.audits[id], change);
  return report;
};

test('a compliant page passes, and INP is named as not measured', () => {
  const { status, out } = run();
  assert.equal(status, 0, out);
  assert.match(out, /^PASS: http:\/\/127\.0\.0\.1:48367\/good\.html/);
  assert.match(out, /INP is not measured/);
});

test('a page with accessibility faults fails, and each is named', () => {
  const { status, out } = run({ report: read('fail') });
  assert.equal(status, 1, out);
  assert.match(out, /^FAIL/);
  for (const id of ['button-name', 'color-contrast', 'html-has-lang'])
    assert.ok(out.includes(id), id);
  assert.match(out, /4 failed accessibility audits/);
});

test('one seeded accessibility fault fails', () => {
  const report = withAudit('button-name', { score: 0 });
  const { status, out } = run({ report });
  assert.equal(status, 1, out);
  assert.match(out, /button-name/);
});

for (const [id, over, limit] of [
  [LCP, 2500.4, 2500],
  ['cumulative-layout-shift', 0.11, 0.1],
  ['total-blocking-time', 201, 200],
])
  test(`${id} fails above ${limit} and passes at it`, () => {
    const slow = run({ report: withAudit(id, { numericValue: over }) });
    assert.equal(slow.status, 1, slow.out);
    assert.ok(slow.out.includes(String(over)), slow.out);
    const atLimit = withAudit(id, { numericValue: limit });
    assert.equal(run({ report: atLimit }).status, 0);
  });

test('an audit that Lighthouse itself hides does not count', () => {
  const report = withAudit('td-has-header', {
    score: 0,
    scoreDisplayMode: 'binary',
  });
  assert.equal(run({ report }).status, 0);
});

const without = (change) => {
  const report = read('pass');
  change(report);
  return report;
};
for (const [what, report] of [
  ['a missing metric', without((r) => delete r.audits[LCP])],
  [
    'a metric that could not be measured',
    withAudit(LCP, { scoreDisplayMode: 'error', numericValue: undefined }),
  ],
  [
    'an accessibility audit that could not be run',
    withAudit('button-name', { score: null, scoreDisplayMode: 'error' }),
  ],
  ['no accessibility part', without((r) => delete r.categories.accessibility)],
  [
    'a page that did not load',
    without((r) => {
      r.runtimeError = { code: 'NO_FCP', message: 'no paint' };
    }),
  ],
  ['a file that is no report', '[]'],
  ['a file that is no JSON', 'nope'],
])
  test(`${what} is an error, never a pass`, () => {
    const { status, out } = run({ report });
    assert.equal(status, 2, out);
    assert.doesNotMatch(out, /PASS/);
  });

for (const [what, asked, measured, status] of [
  ['its login page', 'https://a.test/app', 'https://a.test/login', 2],
  ['a login on another host', 'https://a.test/', 'https://id.a.test/', 2],
  ['a login view', 'https://a.test/?view=me', 'https://a.test/?view=in', 2],
  ['a login route', 'https://a.test/#/me', 'https://a.test/#/login', 2],
  ['https', 'http://a.test/app', 'https://a.test/app/', 0],
  ['its first route', 'https://a.test/', 'https://a.test/?lang=en#/', 0],
])
  test(`a page that redirects to ${what} gives exit ${status}`, () => {
    const report = {
      ...read('pass'),
      requestedUrl: asked,
      finalDisplayedUrl: measured,
    };
    const result = run({ report });
    assert.equal(result.status, status, result.out);
    assert.equal(result.out.includes('PASS'), status === 0);
    if (status === 2)
      assert.ok(result.out.includes(asked) && result.out.includes(measured));
  });

test('the result names every limit and where the limits come from', () => {
  const defaults = run().out;
  for (const limit of ['2500 ms', '0.1', '200 ms', '0'])
    assert.ok(defaults.includes(`(at most ${limit})`), limit);
  assert.match(defaults, /Limits: the defaults, because .*design-budgets-/);
  const own = run({
    report: read('fail'),
    budgets: { budgets: { 'failed-accessibility-audits': 99 } },
  });
  assert.equal(own.status, 0, own.out);
  assert.match(own.out, /Failed accessibility audits: 4 \(at most 99\)/);
  assert.match(own.out, /Limits: docs\/design-budgets\.json/);
});

for (const args of [[], ['none.json'], ['--fast', 'report.json'], ['a', 'b']])
  test(`exit 2 for the arguments [${args.join(' ')}]`, () => {
    assert.equal(run({ args }).status, 2);
  });

test('the file of the project overrides a number and keeps the others', () => {
  const report = withAudit(LCP, { numericValue: 3000 });
  assert.equal(
    run({ report, budgets: { budgets: { [LCP]: 3000 } } }).status,
    0
  );
  const strict = run({ budgets: { budgets: { [LCP]: 500 } } });
  assert.equal(strict.status, 1, strict.out);
  assert.match(strict.out, /at most 500 ms/);
});

test('an exception lets its audit through, a metric too, and says so', () => {
  const one = withAudit('button-name', { score: 0 });
  one.audits[LCP].numericValue = 4000;
  const exceptions = ['button-name', LCP].map((audit) => ({
    ...EXCEPTION,
    audit,
  }));
  const { status, out } = run({ report: one, budgets: { exceptions } });
  assert.equal(status, 0, out);
  assert.match(out, /button-name.*Sam.*The picture is replaced in March/);
  const other = run({ report: one, budgets: { exceptions: [exceptions[0]] } });
  assert.equal(other.status, 1, other.out);
});

test('an exception does not stand in for a metric that is missing', () => {
  const { status } = run({
    report: without((r) => delete r.audits[LCP]),
    budgets: { exceptions: [{ ...EXCEPTION, audit: LCP }] },
  });
  assert.equal(status, 2);
});

test('an exception holds through its last day and fails after it', () => {
  const at = (expires) =>
    run({ budgets: { exceptions: [{ ...EXCEPTION, expires }] } });
  // Not today itself: the day could change during the run.
  assert.equal(at(day(1)).status, 0);
  const past = at(day(-1));
  assert.equal(past.status, 1, past.out);
  assert.match(past.out, /image-alt.*expired/);
});

test('the last day counts in full', async () => {
  const { exceptionProblem } = await import(SCRIPT);
  const exception = { ...EXCEPTION, expires: '2027-01-31' };
  assert.equal(exceptionProblem(exception, '2027-01-31'), null);
  assert.match(exceptionProblem(exception, '2027-02-01'), /expired/);
});

for (const [what, change] of [
  ...Object.keys(EXCEPTION).map((key) => [`no ${key}`, { [key]: undefined }]),
  ['an empty reason', { reason: ' ' }],
  ['a day that does not exist', { expires: '2099-02-31' }],
  ['a date in words', { expires: 'next year' }],
])
  test(`an exception with ${what} fails`, () => {
    const exceptions = [{ ...EXCEPTION, ...change }];
    const { status, out } = run({ budgets: { exceptions } });
    assert.equal(status, 1, out);
    assert.match(out, /^FAIL[^]*exception 1/);
  });

for (const [what, budgets] of [
  ['an unknown key', { budget: {} }],
  ['an unknown budget', { budgets: { lcp: 1 } }],
  ['an unknown key in an exception', { exceptions: [{ ...EXCEPTION, by: 1 }] }],
  ['a number as text', { budgets: { [LCP]: '2500' } }],
  ['a number below 0', { budgets: { [LCP]: -1 } }],
  ['exceptions that are no list', { exceptions: EXCEPTION }],
  ['no JSON', '{'],
])
  test(`${what} in docs/design-budgets.json is an error`, () => {
    const { status, out } = run({ budgets });
    assert.equal(status, 2, out);
    assert.match(out, /docs\/design-budgets\.json/);
  });
