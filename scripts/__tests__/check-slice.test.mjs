// Run: node --test scripts/__tests__/check-slice.test.mjs
//
// Modules are imported inside each case, so a case fails only for the module
// it needs and the cases of finished modules pass on their own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE_PATH = fileURLToPath(
  new URL('./fixtures/slice-set-valid.md', import.meta.url)
);
const FIXTURE = readFileSync(FIXTURE_PATH, 'utf8');

/** Imports a script by its path under `scripts/`. */
const load = (name) => import(new URL(`../${name}`, import.meta.url).href);

/** Runs `main` with stdout captured; returns the exit code and the output. */
async function runMain(argv) {
  const { main } = await load('check-slice.mjs');
  const out = [];
  const { write } = process.stdout;
  const errWrite = process.stderr.write;
  process.stdout.write = (chunk) => (out.push(chunk), true);
  process.stderr.write = () => true;
  try {
    return { code: main(argv), out: out.join('') };
  } finally {
    process.stdout.write = write;
    process.stderr.write = errWrite;
  }
}

/** Writes `text` to a temporary file, runs `fn(path)`, then removes it. */
async function withFile(text, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'check-slice-'));
  try {
    const file = join(dir, 'slice-set.md');
    writeFileSync(file, text);
    return await fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a valid slice-set passes the check', async () => {
  const { code, out } = await runMain([FIXTURE_PATH]);
  assert.equal(code, 0, out);
  assert.match(out, /^PASS/);
});

test('an acceptance criterion without a test row fails and is named', async () => {
  const row =
    '- **AC2** `api/src/__tests__/reset-request.test.ts`: fails first because POST /auth/reset returns 404 for an unknown email too\n';
  assert.ok(FIXTURE.includes(row), 'fixture lacks the AC2 test row');
  const { code, out } = await withFile(FIXTURE.replace(row, ''), (file) =>
    runMain([file])
  );
  assert.equal(code, 1);
  assert.match(out, /^FAIL/);
  assert.match(out, /AC2/);
});

// --- One slice at a time -------------------------------------------------------

/** The two slices of the fixture: full-stack, then frontend-only with a flag. */
const [, SLICE1, SLICE2] = FIXTURE.split(/^(?=# \[SLICE )/m);

/** Replaces `from` with `to`, failing loudly if the text no longer contains it. */
const edit = (text, from, to) => {
  assert.ok(text.includes(from), `fixture lacks: ${from}`);
  return text.replace(from, to);
};
const has = (errors, part) => errors.some((e) => e.includes(part));

test('tokenize: headings, labels, fences and checkbox lines', async () => {
  const { tokenize } = await load('slice/tokenize.mjs');
  const tokens = tokenize(SLICE1);
  const find = (kind, text) =>
    tokens.find((t) => t.kind === kind && t.text === text);

  assert.equal(tokens[0].kind, 'title');
  assert.equal(find('heading', '### Backend').section, '## Technical details');
  assert.equal(find('heading', '### Backend').block, 'Backend');
  assert.equal(find('label', 'Scope').value, 'Full-stack');
  assert.equal(find('label', 'Covers').section, '## Slice');
  // A fenced example is skipped; the prompt's text fence is kept line by line.
  assert.equal(find('line', '{ email: string }'), undefined);
  assert.ok(find('prompt', 'Scope: Full-stack'));
  assert.ok(find('line', '- [ ] QA-ready: this slice alone'));
  assert.equal(find('line', '---'), undefined);
});

test('tokenize: the template is read out of the template skill', async () => {
  const { readTemplate, TEMPLATE_SKILL } = await load('slice/tokenize.mjs');
  const template = readTemplate(readFileSync(TEMPLATE_SKILL, 'utf8'));
  assert.match(template, /^# \[SLICE \{n\}\/\{N\}\] /);
  assert.ok(template.includes('## Acceptance tests'));
  assert.ok(template.includes('```text\nImplement "[SLICE {n}/{N}]'));
  assert.ok(template.trimEnd().endsWith('```'));
  assert.throws(() => readTemplate('# no markers here'), /template/);
});

/** Tokens of the real template, read from the template skill. */
async function templateTokens() {
  const { tokenize, readTemplate, TEMPLATE_SKILL } =
    await load('slice/tokenize.mjs');
  return tokenize(readTemplate(readFileSync(TEMPLATE_SKILL, 'utf8')));
}

test('structure: the expected items follow the template order', async () => {
  const { expectedStructure } = await load('slice/structure.mjs');
  const { structure } = expectedStructure(await templateTokens(), {
    scope: 'Full-stack',
    hasPoints: true,
  });
  const at = (item) => {
    assert.ok(structure.includes(item), `missing item: ${item}`);
    return structure.indexOf(item);
  };

  assert.equal(structure[0], 'title');
  assert.ok(at('label:Slice') < at('label:Covers'));
  assert.ok(at('label:Covers') < at('label:Scope'));
  assert.equal(
    at('## Acceptance tests'),
    at('## Acceptance criteria (GWT)') + 1
  );
  assert.ok(at('line:- [ ] GWT defined') < at('line:- [ ] Deployable: '));
  assert.ok(at('### Frontend') < at('### Backend'));
  assert.ok(at('label:Confirmer') < at('## Contract confirmations'));
  assert.ok(at('prompt:Implement "') < at('prompt:Goal:'));
  assert.ok(at('prompt:Frontend:') < at('prompt:Backend:'));
  assert.ok(at('prompt:Tests:') < at('prompt:Done when:'));
  // A fixed sentence of the prompt is part of the structure, word for word.
  at(
    'prompt:Write the acceptance tests first and run them. Each must fail for the reason given under Acceptance tests before any code is written.'
  );
});

test('structure: the blocks follow the scope and the contract points', async () => {
  const { expectedStructure } = await load('slice/structure.mjs');
  const tokens = await templateTokens();
  const frontend = expectedStructure(tokens, {
    scope: 'Frontend only',
    hasPoints: false,
  });
  assert.ok(frontend.structure.includes('### Frontend'));
  assert.ok(!frontend.structure.includes('### Backend'));
  assert.ok(!frontend.structure.includes('label:Schema/migration delta'));
  assert.ok(!frontend.structure.includes('prompt:Backend:'));
  assert.deepEqual(frontend.excludedPromptPrefixes, ['Backend:']);
  assert.ok(!frontend.structure.includes('label:Confirmer'));

  const backend = expectedStructure(tokens, {
    scope: 'Backend only',
    hasPoints: true,
  });
  assert.ok(!backend.structure.includes('### Frontend'));
  assert.ok(backend.structure.includes('label:Schema/migration delta'));
  assert.deepEqual(backend.excludedPromptPrefixes, ['Frontend:']);
});

/** Structure differences between one slice and the real template. */
async function structureErrors(slice) {
  const { tokenize } = await load('slice/tokenize.mjs');
  const { checkStructure } = await load('slice/structure.mjs');
  return checkStructure(tokenize(slice), await templateTokens());
}

test('structure: both fixture slices match the template', async () => {
  assert.deepEqual(await structureErrors(SLICE1), []);
  assert.deepEqual(await structureErrors(SLICE2), []);
});

test('structure: a missing heading, a moved label and an extra line are reported', async () => {
  const missing = await structureErrors(edit(SLICE1, '## Data source\n', ''));
  assert.equal(missing.length, 1);
  assert.match(missing[0], /expected "## Data source", found "label:Source"/);

  const moved = await structureErrors(
    edit(
      SLICE1,
      '- **Covers:** R1, R2\n- **Scope:** Full-stack\n',
      '- **Scope:** Full-stack\n- **Covers:** R1, R2\n'
    )
  );
  assert.match(moved[0], /expected "label:Covers", found "label:Scope"/);

  // A frontend-only slice may not carry the backend's prompt line.
  const extra = await structureErrors(
    edit(
      SLICE2,
      'Contract assumptions:\n',
      'Backend:\n- Extend it\n\nContract assumptions:\n'
    )
  );
  assert.match(extra[0], /found "prompt:Backend:"/);

  const cut = await structureErrors(
    edit(SLICE1, 'Done when: every', 'Finally: every')
  );
  assert.match(cut[0], /expected "prompt:Done when:", found "\(end\)"/);
});

/** Value-rule errors of one slice. */
async function valueErrors(slice, expected = {}) {
  const { tokenize } = await load('slice/tokenize.mjs');
  const { checkValues } = await load('slice/values.mjs');
  return checkValues(tokenize(slice), { n: null, total: null, ...expected });
}

test('values: title and numbering', async () => {
  assert.deepEqual(await valueErrors(SLICE1), []);
  assert.deepEqual(await valueErrors(SLICE2), []);
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));

  assert.ok(has(await bad('# [SLICE 1/2]', '# SLICE 1/2'), 'Title must match'));
  assert.ok(
    has(await bad('# [SLICE 1/2]', '# [SLICE 3/2]'), 'between 1 and N')
  );
  assert.ok(has(await valueErrors(SLICE1, { n: 2 }), 'expected 2'));
  assert.ok(has(await valueErrors(SLICE1, { total: 4 }), 'expected 4'));
  assert.ok(
    has(await bad('1 of 2 (impl', '2 of 2 (impl'), '"Slice" must read')
  );
  assert.ok(
    has(await bad('**Covers:** R1, R2', '**Covers:** all'), '"Covers"')
  );
});

test('values: scope and counterpart', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad('**Scope:** Full-stack', '**Scope:** Everything'),
      '"Scope" must be one of'
    )
  );
  assert.ok(
    has(
      await bad('N/A: full-stack\n- **Depends', '⚠ none found\n- **Depends'),
      'full-stack slice must have'
    )
  );
  assert.ok(
    has(
      await bad('N/A: full-stack\n- **Depends', 'someone\n- **Depends'),
      '"Counterpart" must be'
    )
  );
  const single = await valueErrors(
    edit(
      SLICE2,
      '**Counterpart:** ⚠ none found',
      '**Counterpart:** N/A: full-stack'
    )
  );
  assert.ok(has(single, 'single-sided slice cannot have'));
  const wrongSide = await valueErrors(
    edit(
      SLICE2,
      '**Counterpart:** ⚠ none found',
      '**Counterpart:** Not needed: no frontend change'
    )
  );
  assert.ok(has(wrongSide, 'frontend-only slice can only be'));
});

test('values: flag, removal and deployable', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad('**Flag required:** no', '**Flag required:** maybe'),
      '"Flag required" must be'
    )
  );
  assert.ok(
    has(
      await bad('**Removal:** N/A', '**Removal:** later'),
      '"Removal" must be "N/A"'
    )
  );
  assert.ok(
    has(
      await bad(
        'Deployable: no incomplete behaviour is reachable',
        'Deployable: ok'
      ),
      '"Deployable" must be'
    )
  );
  const flagged = await valueErrors(
    edit(
      SLICE2,
      '**Removal:** Flag owner removes at go-live.',
      '**Removal:** N/A'
    )
  );
  assert.ok(has(flagged, 'when a flag is required'));
});

test('values: data source', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad('**Source:** Real contract', '**Source:** N/A'),
      'must state its data source'
    )
  );
  assert.ok(
    has(
      await bad('**Source:** Real contract', '**Source:** Guess'),
      '"Source" must be one of'
    )
  );
  const single = await valueErrors(
    edit(SLICE2, '**Source:** N/A', '**Source:** Real contract')
  );
  assert.ok(has(single, 'single-sided slice must have "Source: N/A"'));
});

test('values: QA-ready follows the counterpart', async () => {
  const alone = await valueErrors(
    edit(SLICE1, 'QA-ready: this slice alone', 'QA-ready: later')
  );
  assert.ok(has(alone, '"QA-ready" must be "this slice alone"'));
  const half = await valueErrors(
    edit(
      SLICE2,
      'QA-ready: only when counterpart still to be created is complete',
      'QA-ready: this slice alone'
    )
  );
  assert.ok(has(half, '"QA-ready" must be "only when counterpart'));
});

test('values: sizing fields', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad('≤ 2 working days (hard limit)', '3 days'),
      '"Active days" must read'
    )
  );
  assert.ok(has(await bad('12 (deep)', 'a dozen'), '"Files (est.)" must be'));
  assert.ok(has(await bad('12 (deep)', '30 (deep)'), 'Over 24 files'));
  assert.ok(has(await bad('12 (deep)', '50 (shallow)'), 'never over 45'));
  assert.deepEqual(await bad('12 (deep)', '30 (shallow)'), []);
  assert.ok(
    has(
      await bad('3.5 working days', '3.5 days'),
      '"Expected lead time" must be'
    )
  );
  assert.ok(
    has(
      await bad('**Confidence:** High', '**Confidence:** Sure'),
      '"Confidence" must be one of'
    )
  );
});

test('values: story sentence and acceptance criteria shape', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad(
        'I can **request a reset link by email** [happy path].',
        'I can request a link.'
      ),
      '"Vertical slice" must be one line'
    )
  );
  assert.ok(
    has(
      await bad(
        '- **AC2** **Given** an unknown email **When** I submit the form **Then**',
        '- It works because'
      ),
      'Given/When/Then'
    )
  );
  // Ids run AC1, AC2 in order: a gap would hide a dropped criterion.
  assert.ok(
    has(
      await bad('- **AC2** **Given**', '- **AC3** **Given**'),
      'must run AC1, AC2'
    )
  );
});

test('values: contract points and confirmations pair up', async () => {
  const bad2 = (from, to) => valueErrors(edit(SLICE2, from, to));
  assert.ok(
    has(
      await bad2('- **A1** Status', '- **A2** Status'),
      'must match the confirmation IDs'
    )
  );
  assert.ok(
    has(
      await bad2('- **A1** `ResetToken', '- **A2** `ResetToken'),
      'must run A1, A2'
    )
  );
  assert.ok(
    has(
      await bad2('Status: Pending', 'Status: Maybe'),
      '"Contract confirmations" must be'
    )
  );
  assert.ok(
    has(
      await bad2(
        'Contract points: every point confirmed and aligned, no `ASSUMPTION(` markers left',
        'Contract points: N/A'
      ),
      '"Contract points" must read'
    )
  );
  const bad1 = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad1(
        'N/A: no unconfirmed points',
        '- **A1** Status: Pending · Confirmed by: nobody · Aligned in code: No'
      ),
      'go together'
    )
  );
  assert.ok(
    has(
      await bad1('Contract points: N/A', 'Contract points: done'),
      '"Contract points" must be "N/A"'
    )
  );
  assert.ok(
    has(
      await bad1('\nNone\n', '\nNothing to confirm\n'),
      '"Unconfirmed contract points" must be'
    )
  );
});

test('values: the technical prompt names the same slice and scope', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  assert.ok(
    has(
      await bad('Implement "[SLICE 1/2]', 'Implement "[SLICE 2/2]'),
      'must name the same'
    )
  );
  assert.ok(
    has(
      await bad('Scope: Full-stack\nFeature', 'Scope: Frontend only\nFeature'),
      '"Scope:" must start with'
    )
  );
  const noFence = await bad('```text\nImplement', '```\nImplement');
  assert.ok(has(noFence, 'The technical prompt must be a ```text block'));
});

test('values: every acceptance criterion is paired with a test', async () => {
  const bad = (from, to) => valueErrors(edit(SLICE1, from, to));
  const row2 =
    '- **AC2** `api/src/__tests__/reset-request.test.ts`: fails first because POST /auth/reset returns 404 for an unknown email too\n';

  assert.ok(
    has(await bad(row2, ''), 'AC2 has no row under "Acceptance tests"')
  );
  assert.ok(has(await bad(row2, row2 + row2), 'AC2 has more than one row'));
  assert.ok(
    has(
      await bad(row2, row2 + row2.replace('AC2', 'AC3')),
      'names AC3, which is not an acceptance criterion'
    )
  );
  assert.ok(
    has(
      await bad(
        ': fails first because POST /auth/reset returns 404, the',
        ': the'
      ),
      '"Acceptance tests" lines must read'
    )
  );
  // The prompt's Tests list names the same file with the id.
  assert.ok(
    has(
      await bad(
        'reset-request.test.ts (AC1, AC2):',
        'reset-request.test.ts (AC1):'
      ),
      'with AC2'
    )
  );
  assert.ok(
    has(
      await bad(
        '- api/src/__tests__/reset-request.test.ts (AC1, AC2):',
        '- api/src/__tests__/other.test.ts (AC1, AC2):'
      ),
      'with AC1'
    )
  );
  assert.ok(
    has(
      await bad(
        'reset-request.test.ts (AC1, AC2): the',
        'reset-request.test.ts: the'
      ),
      'A "Tests:" line'
    )
  );
});

test('placeholder: none of the template or made-up ones may remain', async () => {
  const { tokenize, readTemplate, TEMPLATE_SKILL } =
    await load('slice/tokenize.mjs');
  const { checkPlaceholders } = await load('slice/placeholders.mjs');
  const template = readTemplate(readFileSync(TEMPLATE_SKILL, 'utf8'));
  const errors = (slice) => checkPlaceholders(slice, template, tokenize(slice));

  assert.deepEqual(errors(SLICE1), []);
  assert.deepEqual(errors(SLICE2), []);
  assert.ok(
    has(
      errors(
        edit(
          SLICE1,
          '**Story:** docs/stories/password-reset.md',
          '**Story:** {story reference}'
        )
      ),
      'Template placeholder left in the slice: {story reference}'
    )
  );
  assert.ok(
    has(
      errors(
        edit(SLICE1, 'reset form and its confirmation state', '{made up}')
      ),
      'Unfilled placeholder: {made up}'
    )
  );
  // Braces inside inline code and inside the prompt block are code, not gaps.
  assert.deepEqual(
    errors(edit(SLICE1, 'Reuse LoginForm', 'Reuse LoginForm({ email })')),
    []
  );
});

// --- The whole slice-set ---------------------------------------------------------

test('set-level: the file splits into a preamble and its slices', async () => {
  const { splitSet } = await load('slice/set.mjs');
  const { preamble, slices } = splitSet(FIXTURE);
  const lines = FIXTURE.split('\n');

  assert.ok(preamble.startsWith('# Slice set: Password reset'));
  assert.equal(slices.length, 2);
  assert.equal(slices[0].text, SLICE1);
  assert.equal(slices[1].text, SLICE2);
  assert.equal(
    lines[slices[1].startLine - 1],
    '# [SLICE 2/2] Show when the reset link expires'
  );
  assert.equal(slices[0].endLine, slices[1].startLine - 1);
  assert.equal(slices[1].endLine, lines.length - 1);
  // A heading inside a code fence starts nothing.
  const fenced = edit(
    FIXTURE,
    '{ expiresAt: string }',
    '# [SLICE 9/9] not a slice'
  );
  assert.equal(splitSet(fenced).slices.length, 2);
});

test('set-level: rows are covered, gaps stay out and the ledger is complete', async () => {
  const { checkSet } = await load('slice/set.mjs');
  const bad = (from, to) => checkSet(edit(FIXTURE, from, to));

  assert.deepEqual(checkSet(FIXTURE), []);
  assert.ok(
    has(
      bad('- **Covers:** R3', '- **Covers:** R1'),
      'R3 is covered by no slice'
    )
  );
  assert.ok(
    has(
      bad('- **Covers:** R3', '- **Covers:** R3, R9'),
      'Slice 2 covers R9, which is not in the Requirement Inventory'
    )
  );
  assert.ok(
    has(
      bad(
        '- Extend AuthService',
        '- Extend AuthService and call auditLog.write'
      ),
      'Slice 1 uses `auditLog.write`, which is still a grounding gap (G1)'
    )
  );
  assert.ok(
    has(
      bad(
        '| 2     | Show when the reset link expires                  | emitted |\n',
        ''
      ),
      '"Slice Ledger" has 1 row for 2 slices'
    )
  );
  assert.ok(has(bad('## Grounding gaps', '## Gaps'), 'the file must hold'));
  assert.ok(
    has(
      bad('# Slice set: Password reset', '# Password reset'),
      'must start with "# Slice set: <story title>"'
    )
  );
  assert.ok(has(bad('| R2  |', '| R4  |'), 'must run R1, R2, R3'));
  assert.ok(
    has(
      bad('- **G1** `auditLog.write`: no', '- auditLog.write: no'),
      '"Grounding gaps" must be "None" or'
    )
  );
  assert.deepEqual(
    checkSet(FIXTURE.replace(/- \*\*G1\*\* .+\n/, 'None\n')),
    []
  );
  assert.ok(has(checkSet(FIXTURE.split('# [SLICE 1/2]')[0]), 'holds no slice'));
});

test('index: the derived index lists slices, criteria, tests and rows', async () => {
  const { buildIndex } = await load('slice/set.mjs');
  const index = buildIndex(FIXTURE);

  assert.equal(index.title, 'Password reset');
  assert.deepEqual(index.inventory, ['R1', 'R2', 'R3']);
  assert.deepEqual(index.gaps, [{ id: 'G1', term: 'auditLog.write' }]);
  assert.deepEqual(
    index.slices.map((s) => [s.n, s.total, s.scope, s.flag, s.covers.join()]),
    [
      [1, 2, 'Full-stack', null, 'R1,R2'],
      [2, 2, 'Frontend only', 'passwordResetExpiry', 'R3'],
    ]
  );
  assert.equal(
    index.slices[0].title,
    'Request a password reset link from the login page'
  );
  assert.equal(
    index.slices[1].startLine,
    FIXTURE.split('\n').indexOf(
      '# [SLICE 2/2] Show when the reset link expires'
    ) + 1
  );
  assert.deepEqual(index.slices[1].acceptance, [
    {
      id: 'AC1',
      criterion:
        '**Given** a valid reset link **When** I open the reset page **Then** I see "This link expires in 30 minutes."',
      test: 'web/src/__tests__/ResetPage.test.tsx',
      failsBecause: 'the page renders no expiry text',
    },
  ]);
  assert.equal(index.slices[0].acceptance.length, 2);
});

// --- Command line ----------------------------------------------------------------

test('cli: usage errors exit 2, differences exit 1, a pass exits 0', async () => {
  const { parseArgs } = await load('check-slice.mjs');
  assert.throws(() => parseArgs([]), /required/);
  assert.throws(() => parseArgs(['--bogus', 'set.md']), /unknown/);
  assert.throws(() => parseArgs(['--template']), /needs a path/);
  assert.deepEqual(parseArgs(['--json', '-']), {
    template: null,
    file: '-',
    json: true,
  });

  assert.equal((await runMain([])).code, 2);
  assert.equal((await runMain(['/no/such/slice-set.md'])).code, 2);
  assert.equal(
    (await runMain(['--template', '/no/such/skill.md', FIXTURE_PATH])).code,
    2
  );

  const pass = await runMain([FIXTURE_PATH]);
  assert.equal(pass.code, 0);
  assert.equal(
    pass.out,
    'PASS: 2 slices, 3 acceptance criteria paired with tests\n'
  );

  const broken = edit(FIXTURE, '# [SLICE 2/2] Show', '# [SLICE 2/3] Show');
  const fail = await withFile(broken, (file) => runMain([file]));
  assert.equal(fail.code, 1);
  assert.match(fail.out, /^FAIL \(\d+\)\n- /);
  assert.match(fail.out, /- Slice 2: Slice total is 3, expected 2\./);
});

test('cli: --json prints the derived index, and only for a valid set', async () => {
  const { code, out } = await runMain(['--json', FIXTURE_PATH]);
  assert.equal(code, 0);
  const index = JSON.parse(out);
  assert.equal(index.slices.length, 2);
  assert.equal(
    index.slices[0].acceptance[1].test,
    'api/src/__tests__/reset-request.test.ts'
  );

  const broken = edit(FIXTURE, '- **Covers:** R3', '- **Covers:** R1');
  const fail = await withFile(broken, (file) => runMain(['--json', file]));
  assert.equal(fail.code, 1);
  assert.match(fail.out, /^FAIL \(1\)\n- R3 is covered by no slice\.\n$/);
});

test('cli: checkSlice joins structure, value and placeholder errors', async () => {
  const { checkSlice } = await load('check-slice.mjs');
  const { readTemplate, TEMPLATE_SKILL } = await load('slice/tokenize.mjs');
  const templateText = readTemplate(readFileSync(TEMPLATE_SKILL, 'utf8'));
  const run = (sliceText) =>
    checkSlice({ sliceText, templateText, n: 1, total: 2 });

  assert.deepEqual(run(SLICE1), []);
  const errors = run(
    edit(
      edit(SLICE1, '## Data source\n', ''),
      '**Confidence:** High',
      '**Confidence:** {High | Medium | Low}'
    )
  );
  assert.ok(has(errors, 'Structure differs at item'));
  assert.ok(has(errors, '"Confidence" must be one of'));
  assert.ok(
    has(errors, 'Template placeholder left in the slice: {High | Medium | Low}')
  );
});

test('cli: started through a symlink it still runs and prints the result', () => {
  // A guard that compares the path as typed with the real path is false here,
  // and the script would exit 0 without checking anything: a false pass.
  const dir = mkdtempSync(join(tmpdir(), 'check-slice-link-'));
  try {
    const link = join(dir, 'check-slice.mjs');
    symlinkSync(
      fileURLToPath(new URL('../check-slice.mjs', import.meta.url)),
      link
    );
    const out = execFileSync(process.execPath, [link, FIXTURE_PATH], {
      encoding: 'utf8',
    });
    assert.match(out, /^PASS: 2 slices/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- Documentation ---------------------------------------------------------------

test('docs: the skills page names the check commands and the pairing rule', () => {
  const page = readFileSync(
    fileURLToPath(new URL('../../docs/skills.md', import.meta.url)),
    'utf8'
  ).replace(/\s+/g, ' ');

  assert.ok(page.includes('## Slice-set format and check'));
  assert.ok(page.includes('./.ai/rtk-run run check-slice'));
  assert.ok(page.includes('node scripts/check-slice.mjs'));
  assert.ok(page.includes('## Acceptance tests'));
  assert.match(page, /every acceptance criterion .* paired with a test/i);
  assert.ok(page.includes('slice-set not checked'));
});
