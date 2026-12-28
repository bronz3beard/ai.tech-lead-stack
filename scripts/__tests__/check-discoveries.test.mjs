// Run: node --test scripts/__tests__/check-discoveries.test.mjs
//
// The script is imported inside each case, so every case fails on its own
// while the script does not exist yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Three accepted records: technical-only, criteria and tests, business rule. */
const RECORDS = `# Discoveries

## D1

- **Slice and task:** S1, task 3.
- **Observation:** the reset route already limits requests by IP.
- **Evidence:** \`api/src/routes/auth.ts:42\`
- **Impact:** technical-only.
- **Decision:** reuse the existing limiter; task 4 of the plan is amended.
- **Status:** accepted.
- **Approver:** not needed (technical-only).
- **Follow-ups:** none.

## D2

- **Slice and task:** S1, task 5.
- **Observation:** the confirmation text in the design differs from the story.
- **Evidence:** \`pnpm test reset-request\` prints
  \`Expected: "we sent a link"\`.
- **Impact:** acceptance criteria, tests.
- **Decision:** AC2 uses the text of the design.
- **Status:** accepted.
- **Approver:** the product owner, 2026-12-01.
- **Follow-ups:** none.

## D3

- **Slice and task:** S2, task 2.
- **Observation:** a link must expire after 15 minutes, not 30.
- **Evidence:** \`docs/security.md:12\`
- **Impact:** business rule.
- **Decision:** rule 1 of the story changes to 15 minutes.
- **Status:** accepted.
- **Approver:** the PM, 2026-12-02.
- **Follow-ups:** none.
`;
const PLAN =
  '## Risks & Verification\n\nDiscoveries: D1, D2 and D3 amend tasks 4 and 5.\n';
const SLICE_SET = '# Slice set: Password reset\n\nAC2 was amended by D2.\n';
const STORY = '# Story: Password reset\n\nRule 1 was amended by D3.\n';

/** Runs `main` with its output captured; returns the exit code and stdout. */
async function run(argv) {
  const { main } = await import(
    new URL('../check-discoveries.mjs', import.meta.url).href
  );
  const out = [];
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write];
  stdout.write = (chunk) => (out.push(chunk), true);
  stderr.write = () => true;
  try {
    return { code: main(argv), out: out.join('') };
  } finally {
    [stdout.write, stderr.write] = writes;
  }
}

/** Writes `files` (relative path: text) to a new folder; `fn(dir)` uses it. */
async function inDir(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'check-discoveries-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Checks a records file on its own. */
const check = (records) =>
  inDir({ 'discoveries.md': records }, (dir) =>
    run([join(dir, 'discoveries.md')])
  );

/** Checks the records against a plan, a slice-set and a story. */
const checkFlow = ({
  records = RECORDS,
  plan = PLAN,
  sliceSet = SLICE_SET,
  story = STORY,
}) =>
  inDir(
    {
      'discoveries.md': records,
      'plan.md': plan,
      'slices.md': sliceSet,
      'story.md': story,
    },
    (dir) =>
      run([
        join(dir, 'discoveries.md'),
        '--plan',
        join(dir, 'plan.md'),
        '--slice-set',
        join(dir, 'slices.md'),
        '--story',
        join(dir, 'story.md'),
      ])
  );

/** `RECORDS` with one exact piece of text replaced. */
function swap(from, to) {
  assert.ok(RECORDS.includes(from), `the fixture lacks: ${from}`);
  return RECORDS.replace(from, to);
}

/** Asserts exactly one finding, and that it matches `names`. */
function oneFinding({ code, out }, names) {
  assert.equal(code, 1, out);
  assert.match(out, /^FAIL \(1\)\n/);
  assert.match(out, names);
}

test('a valid record file passes', async () => {
  const { code, out } = await check(RECORDS);
  assert.equal(code, 0, out);
  assert.match(out, /^PASS: 3 records/);
});

test('no record file is a usage error', async () => {
  assert.equal((await run([])).code, 2);
});

test('a record with a missing field fails', async () => {
  const records = swap(
    '- **Decision:** reuse the existing limiter; task 4 of the plan is amended.\n',
    ''
  );
  oneFinding(await check(records), /D1.*Decision/);
});

test('a record with an empty field fails', async () => {
  oneFinding(
    await check(swap('the reset route already limits requests by IP.', '')),
    /D1.*Observation/
  );
});

test('a record with an unknown impact fails', async () => {
  oneFinding(await check(swap('technical-only.', 'cosmetic.')), /D1.*Impact/);
});

test('an impact may be followed by a sentence or a note in brackets', async () => {
  for (const impact of [
    'technical-only. No test and no criterion changes.',
    'technical-only (the plan wording only).',
  ]) {
    const { code, out } = await check(swap('technical-only.', impact));
    assert.equal(code, 0, out);
  }
});

test('a record with an unknown status fails', async () => {
  oneFinding(
    await check(swap('- **Status:** accepted.', '- **Status:** done.')),
    /D1.*Status/
  );
});

test('ids that do not run D1 to Dn fail: a deleted record leaves a gap', async () => {
  const from = RECORDS.indexOf('## D2');
  const to = RECORDS.indexOf('## D3');
  const records = RECORDS.slice(0, from) + RECORDS.slice(to);
  oneFinding(await check(records), /D3.*D2/);
});

test('an accepted record beyond technical-only with no approver fails', async () => {
  for (const approver of ['not needed.', 'none', 'n/a'])
    oneFinding(
      await check(swap('the product owner, 2026-12-01.', approver)),
      /D2.*approver/i
    );
});

test('a proposed record needs no approver yet', async () => {
  const records = swap(
    '- **Status:** accepted.\n- **Approver:** the PM, 2026-12-02.',
    '- **Status:** proposed.\n- **Approver:** the PM.'
  );
  assert.equal((await check(records)).code, 0);
});

test('evidence: free-form evidence fails', async () => {
  oneFinding(
    await check(
      swap(
        '`api/src/routes/auth.ts:42`',
        'I read the route and it looked fine.'
      )
    ),
    /D1.*Evidence/
  );
});

test('evidence: a command without its output fails', async () => {
  const records = swap(
    '`pnpm test reset-request` prints\n  `Expected: "we sent a link"`.',
    '`pnpm test reset-request`'
  );
  oneFinding(await check(records), /D2.*Evidence/);
});

test('evidence: a command with its output in a fenced block passes', async () => {
  const records = swap(
    '`pnpm test reset-request` prints\n  `Expected: "we sent a link"`.',
    '`pnpm test reset-request`\n\n  ```text\n  Expected: "we sent a link"\n  ```'
  );
  const { code, out } = await check(records);
  assert.equal(code, 0, out);
});

test('flow back: accepted records cited in the plan, slice-set and story pass', async () => {
  const { code, out } = await checkFlow({});
  assert.equal(code, 0, out);
});

test('flow back: an accepted id that is missing from the plan fails', async () => {
  const plan = PLAN.replace('D1, D2 and D3', 'D2 and D3');
  oneFinding(await checkFlow({ plan }), /D1.*plan/);
});

test('flow back: a record that changes criteria or tests must be in the slice-set', async () => {
  oneFinding(
    await checkFlow({ sliceSet: '# Slice set: Password reset\n' }),
    /D2.*slice-set/
  );
});

test('flow back: scope and slice-boundary records must be in the slice-set too', async () => {
  for (const impact of ['scope.', 'slice boundary.'])
    oneFinding(
      await checkFlow({
        records: swap('acceptance criteria, tests.', impact),
        sliceSet: '# Slice set: Password reset\n',
      }),
      /D2.*slice-set/
    );
});

test('flow back: a business-rule record that is missing from the story fails', async () => {
  oneFinding(
    await checkFlow({ story: '# Story: Password reset\n' }),
    /D3.*story/
  );
});

test('flow back: an id inside another id does not count as cited', async () => {
  const plan = PLAN.replace('D1, D2 and D3', 'D12, D2 and D3');
  oneFinding(await checkFlow({ plan }), /D1.*plan/);
});

test('flow back: a proposed record is not required anywhere', async () => {
  const records = swap(
    '- **Status:** accepted.\n- **Approver:** the PM, 2026-12-02.',
    '- **Status:** proposed.\n- **Approver:** the PM.'
  );
  const { code, out } = await checkFlow({
    records,
    story: '# Story: Password reset\n',
  });
  assert.equal(code, 0, out);
});

// --- The acceptance-test lock (--record) -----------------------------------------

/** The two test files the slice-set fixture pairs with its criteria. */
const API_TEST = 'api/src/__tests__/reset-request.test.ts';
const WEB_TEST = 'web/src/__tests__/ResetPage.test.tsx';
const TEST_BODY = "it('answers 200', () => expect(reset()).toBe(200));\n";
const WEAKENED = "it('answers 200', () => expect(reset()).toBeDefined());\n";
/** A checked slice-set that cites D2, as the flow back asks. */
const VALID_SET = `${readFileSync(
  fileURLToPath(new URL('./fixtures/slice-set-valid.md', import.meta.url)),
  'utf8'
)}\nAmended by D2.\n`;
/** `RECORDS` whose D2 names the test file it changes. */
const CITING = swap(
  'AC2 uses the text of the design.',
  `AC2 uses the text of the design; \`${API_TEST}\` is amended.`
);

/**
 * A project folder: the run's files under `run/` and the acceptance tests.
 * `fn` gets `run(...flags)`, `lock()` (the parsed lock file) and
 * `write(name, text)`.
 */
function inProject(
  fn,
  { records = CITING, tests = [API_TEST, WEB_TEST] } = {}
) {
  const files = {
    'run/discoveries.md': records,
    'run/plan.md': PLAN,
    'run/slices.md': VALID_SET,
    'run/story.md': STORY,
    ...Object.fromEntries(tests.map((name) => [name, TEST_BODY])),
  };
  return inDir(files, (dir) =>
    fn({
      dir,
      lock: () =>
        JSON.parse(
          readFileSync(join(dir, 'run/acceptance-tests.lock.json'), 'utf8')
        ),
      write: (name, text) => writeFileSync(join(dir, name), text),
      run: (...flags) =>
        run([
          join(dir, 'run/discoveries.md'),
          ...['plan', 'slice-set', 'story'].flatMap((name) => [
            `--${name}`,
            join(dir, `run/${name === 'slice-set' ? 'slices' : name}.md`),
          ]),
          '--root',
          dir,
          ...flags,
        ]),
    })
  );
}

test('lock: --record writes the hash of every paired test, beside the plan', () =>
  inProject(async ({ run, lock }) => {
    const { code, out } = await run('--record');
    assert.equal(code, 0, out);
    assert.deepEqual(Object.keys(lock().files).sort(), [API_TEST, WEB_TEST]);
    for (const entry of Object.values(lock().files))
      assert.match(entry.sha256, /^[0-9a-f]{64}$/);
  }));

test('lock: a second --record leaves an existing entry as it is', () =>
  inProject(async ({ run, lock, write }) => {
    await run('--record');
    const before = lock();
    write(API_TEST, WEAKENED);
    assert.equal((await run('--record')).code, 0);
    assert.deepEqual(lock(), before);
  }));

test('lock: a paired test that does not exist yet is not recorded', () =>
  inProject(
    async ({ run, lock }) => {
      const { code, out } = await run('--record');
      assert.equal(code, 0, out);
      assert.deepEqual(Object.keys(lock().files), [API_TEST]);
      assert.match(out, /ResetPage\.test\.tsx/);
    },
    { tests: [API_TEST] }
  ));

test('lock: --record needs the plan and the slice-set', async () => {
  await inDir({ 'discoveries.md': RECORDS }, async (dir) =>
    assert.equal((await run([join(dir, 'discoveries.md'), '--record'])).code, 2)
  );
});

test('lock: a re-record is refused without an accepted, approved record that cites the file', async () => {
  const refused = {
    'no such record': [CITING, 'D9'],
    'a technical-only record': [CITING, 'D1'],
    'a record that does not cite the file': [RECORDS, 'D2'],
    'a proposed record': [
      CITING.replace(
        '- **Status:** accepted.\n- **Approver:** the product owner',
        '- **Status:** proposed.\n- **Approver:** the product owner'
      ),
      'D2',
    ],
  };
  for (const [why, [records, id]] of Object.entries(refused))
    await inProject(
      async ({ run, lock, write }) => {
        await run('--record');
        const before = lock();
        write(API_TEST, WEAKENED);
        const { code, out } = await run('--record', '--discovery', id);
        assert.equal(code, 1, `${why}: ${out}`);
        assert.deepEqual(lock(), before, why);
      },
      { records }
    );
});

test('lock: an approved re-record replaces the entry of the cited file only', () =>
  inProject(async ({ run, lock, write }) => {
    await run('--record');
    const before = lock();
    write(API_TEST, WEAKENED);
    const { code, out } = await run('--record', '--discovery', 'D2');
    assert.equal(code, 0, out);
    assert.notEqual(
      lock().files[API_TEST].sha256,
      before.files[API_TEST].sha256
    );
    assert.equal(lock().files[API_TEST].discovery, 'D2');
    assert.deepEqual(lock().files[WEB_TEST], before.files[WEB_TEST]);
  }));

test('a file with no record yet passes', async () => {
  const { code, out } = await check('# Discoveries\n');
  assert.equal(code, 0, out);
  assert.match(out, /^PASS: 0 records/);
});

// --- The acceptance-test guard (--guard) -----------------------------------------

test('guard: tests unchanged since their red run pass', () =>
  inProject(async ({ run }) => {
    await run('--record');
    const { code, out } = await run('--guard');
    assert.equal(code, 0, out);
    assert.match(out, /guard: 2 acceptance tests/i);
  }));

test('guard: a missing lock file fails', () =>
  inProject(async ({ run }) => oneFinding(await run('--guard'), /lock/)));

test('guard: a paired test that the lock does not hold fails', () =>
  inProject(
    async ({ dir, run, write }) => {
      await run('--record');
      mkdirSync(join(dir, dirname(WEB_TEST)), { recursive: true });
      write(WEB_TEST, TEST_BODY);
      oneFinding(await run('--guard'), /ResetPage\.test\.tsx.*lock/);
    },
    { tests: [API_TEST] }
  ));

test('guard: a paired test that never existed fails', () =>
  inProject(
    async ({ run }) => {
      await run('--record');
      oneFinding(await run('--guard'), /ResetPage\.test\.tsx/);
    },
    { tests: [API_TEST] }
  ));

test('guard: a deleted test fails', () =>
  inProject(async ({ dir, run }) => {
    await run('--record');
    unlinkSync(join(dir, API_TEST));
    oneFinding(await run('--guard'), /reset-request\.test\.ts.*deleted/);
  }));

test('guard: a skip marker fails', () =>
  inProject(async ({ run, write }) => {
    await run('--record');
    write(API_TEST, TEST_BODY.replace('it(', 'it.skip('));
    const { code, out } = await run('--guard');
    assert.equal(code, 1, out);
    assert.match(out, /reset-request\.test\.ts.*skip/);
  }));

test('guard: an edited assertion fails, and a second --record does not reset it', () =>
  inProject(async ({ run, write }) => {
    await run('--record');
    write(API_TEST, WEAKENED);
    oneFinding(await run('--guard'), /reset-request\.test\.ts.*changed/);
    await run('--record');
    oneFinding(await run('--guard'), /reset-request\.test\.ts.*changed/);
  }));

test('guard: an edit covered by an approved record passes', () =>
  inProject(async ({ run, write }) => {
    await run('--record');
    write(API_TEST, WEAKENED);
    await run('--record', '--discovery', 'D2');
    const { code, out } = await run('--guard');
    assert.equal(code, 0, out);
  }));

/** A test's data: examples of switched-off tests, which no runner takes. */
const EXAMPLES = 'api/src/__tests__/fixtures/skipped-tests.ts';
const EXAMPLE_ROWS = "export const ROWS = ['it.skip(1)', 'xit(1)'];\n";
/** A project where `file` stands in the place of the first test file. */
const withFile = (file, body, check) =>
  inProject(
    async (project) => {
      project.write(file, body);
      project.write('run/slices.md', VALID_SET.replaceAll(API_TEST, file));
      await project.run('--record');
      await check(project);
    },
    { tests: [file, WEB_TEST] }
  );

test('guard: a fixture may hold examples of skipped tests', () =>
  withFile(EXAMPLES, EXAMPLE_ROWS, async ({ run }) => {
    const { code, out } = await run('--guard');
    assert.equal(code, 0, out);
  }));

test('guard: a fixture that changed still fails', () =>
  withFile(EXAMPLES, EXAMPLE_ROWS, async ({ run, write }) => {
    write(EXAMPLES, "export const ROWS = ['it.skip(1)'];\n");
    oneFinding(await run('--guard'), /skipped-tests\.ts.*changed/);
  }));

test('guard: a skipped test inside a fixtures folder still fails', async () => {
  for (const name of ['a.test.ts', 'a.spec.js', 'a_test.go', 'test_a.py'])
    await withFile(
      `api/fixtures/${name}`,
      "it.skip('a', () => {});\n",
      async ({ run }) => {
        const { code, out } = await run('--guard');
        assert.equal(code, 1, out);
        assert.match(out, /api\/fixtures\/.*skip marker/);
      }
    );
});

test('guard: an approved re-record of a skipped test still fails', () =>
  inProject(async ({ run, write }) => {
    await run('--record');
    write(API_TEST, TEST_BODY.replace('it(', 'it.skip('));
    await run('--record', '--discovery', 'D2');
    oneFinding(await run('--guard'), /reset-request\.test\.ts.*skip/);
  }));

test('guard: --guard needs the plan and the slice-set', async () => {
  await inDir({ 'discoveries.md': RECORDS }, async (dir) =>
    assert.equal((await run([join(dir, 'discoveries.md'), '--guard'])).code, 2)
  );
});

test('lock: a second --record says the earlier entries were kept', () =>
  inProject(async ({ run }) => {
    await run('--record');
    const { code, out } = await run('--record');
    assert.equal(code, 0, out);
    assert.match(out, /RECORDED: 0 new, 2 already locked and kept/);
  }));
