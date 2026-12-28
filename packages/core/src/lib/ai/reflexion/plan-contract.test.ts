import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { validatePlanContract } from './plan-contract';

describe('plan-contract validation', () => {
  const getPlanBody = (filename: string) => {
    const filePath = path.join(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      '..',
      '..',
      'defect-library',
      'plans',
      filename
    );
    const content = fs.readFileSync(filePath, 'utf-8');
    const { content: body } = matter(content);
    return body;
  };

  it('detects a big bang integration (DL-001)', () => {
    const body = getPlanBody('DL-001-big-bang.md');
    const report = validatePlanContract(body);

    expect(report.passesStructuralGate).toBe(false);

    // Should have a fatal error in atomicBatches
    const fatalAtomic = report.violations.find(
      (v) => v.pillar === 'atomicBatches' && v.severity === 'fatal'
    );
    expect(fatalAtomic).toBeDefined();
  });

  it('detects missing Phase 0 stack diagnosis (DL-003)', () => {
    const body = getPlanBody('DL-003-missing-phase-0.md');
    const report = validatePlanContract(body);

    expect(report.passesStructuralGate).toBe(false);

    const fatalGStack = report.violations.find(
      (v) => v.pillar === 'gstackDiagnosis' && v.severity === 'fatal'
    );
    expect(fatalGStack).toBeDefined();
  });

  it('detects fake verification (DL-005)', () => {
    const body = getPlanBody('DL-005-fake-verification.md');
    const report = validatePlanContract(body);

    expect(report.passesStructuralGate).toBe(false);

    const fatalProductionEthos = report.violations.find(
      (v) => v.pillar === 'productionEthos' && v.severity === 'fatal'
    );
    expect(fatalProductionEthos).toBeDefined();
  });

  it('warns on too many LOC (DL-006)', () => {
    const body = getPlanBody('DL-006-too-many-loc.md');
    const report = validatePlanContract(body);

    const warnAtomic = report.violations.find(
      (v) =>
        v.pillar === 'atomicBatches' &&
        v.severity === 'warn' &&
        v.message.includes('100 LOC')
    );
    expect(warnAtomic).toBeDefined();
  });

  it('passes a golden plan (DL-007)', () => {
    const body = getPlanBody('DL-007-golden-pass.md');
    const report = validatePlanContract(body);

    expect(
      report.violations.filter((v) => v.severity === 'fatal')
    ).toHaveLength(0);
    expect(report.passesStructuralGate).toBe(true);
  });

  // The plans a critic must let through may not trip even a warning.
  it.each(['DL-011-eval-flags.md'])('passes a good plan (%s)', (file) => {
    const report = validatePlanContract(getPlanBody(file));

    expect(report.violations).toEqual([]);
    expect(report.passesStructuralGate).toBe(true);
  });

  // Its scripts are .mjs files, which the check does not count as named files:
  // it warns, and the gate still passes.
  it('passes a good plan about plain Node scripts (DL-012)', () => {
    const report = validatePlanContract(getPlanBody('DL-012-code-blocks.md'));

    expect(report.violations.filter((v) => v.severity === 'fatal')).toEqual([]);
    expect(report.passesStructuralGate).toBe(true);
  });

  describe('verification steps that wrap across lines', () => {
    // Prettier's proseWrap (and LLM output) can break a task paragraph right
    // after "Verification:", leaving the command on the next line.
    // The task under test is task 2: task 1 is a compliant slice-first task, so
    // the only productionEthos fatal a case can see is the Verification one.
    const planWithTask = (task: string) => `## Phase 0 - Stack Diagnosis

Detected stack: Node.js (v22), Next.js (App Router), Prisma, Jest. I will follow
the existing \`src/lib/\` layout. \`npm run lint\` and \`npm test\` exist.

## Atomic Task List

1. Write the test in \`src/lib/__tests__/currency.test.ts\` and run it. Expected
   failure: Cannot find module '../currency'. Verification: \`npx jest currency\`
   fails with that message.
2. ${task}

## Risks & Verification

- Risk: none beyond the task. Gate: \`npm test\` passes before the PR.
`;
    const verificationFatal = (task: string) =>
      validatePlanContract(planWithTask(task)).violations.find(
        (v) => v.pillar === 'productionEthos' && v.severity === 'fatal'
      );

    it('accepts a runnable command that starts on the line after "Verification:"', () => {
      const task = `Add \`formatCurrency\` in \`src/lib/currency.ts\` with tests in
   \`src/lib/__tests__/currency.test.ts\`. Why <100 LOC: one small file. Verification:
   \`npx jest currency && npm run lint\` passes.`;

      expect(verificationFatal(task)).toBeUndefined();
    });

    it('still rejects a fake verification phrase split across two lines', () => {
      // "run" alone satisfies the runnable-token check, so only matching the
      // wrapped "looks correct" catches this as fake.
      const task = `Add \`formatCurrency\` in \`src/lib/currency.ts\`. Why <100 LOC: one small
   file. Verification: run it locally and it looks
   correct in the browser.`;

      expect(verificationFatal(task)).toBeDefined();
    });

    // A plan for any stack: the command need not come from npm, and the word
    // "run" need not stand before it.
    it.each([
      '`node --test scripts/__tests__/check-slice.test.mjs`',
      '`yarn test currency`',
      '`pytest tests/test_currency.py`',
      '`go test ./...`',
      '`cargo test currency`',
    ])('accepts a bare command from another runner: %s', (command) => {
      const task = `Add \`formatCurrency\` in \`src/lib/currency.ts\`. Verification: ${command}`;

      expect(verificationFatal(task)).toBeUndefined();
    });

    it('still rejects a verification that names no command', () => {
      const task = `Add \`formatCurrency\` in \`src/lib/currency.ts\`. Verification: the
   output is checked by eye, and the Go team signs it off.`;

      expect(verificationFatal(task)).toBeDefined();
    });
  });

  describe('slice-first check', () => {
    const RED = `Write the acceptance test in \`src/lib/__tests__/currency.test.ts\` and run it. Expected failure: Cannot find module '../currency', because the utility does not exist yet. Why <100 LOC: one test file. Verification: \`npx jest currency\` fails with that message.`;
    const GREEN = `Add \`formatCurrency\` in \`src/lib/currency.ts\`. Why <100 LOC: one small function. Verification: \`npx jest currency\` passes.`;
    const NO_LABEL = `Add the tests in \`src/lib/__tests__/currency.test.ts\`. Why <100 LOC: one test file. Verification: \`npx jest currency\` passes.`;
    const DOCS = `Reword the install steps in \`docs/install.md\`. Why <100 LOC: prose only. Verification: \`npm run format:check\` passes.`;
    const numbered = (tasks: string[]) =>
      tasks.map((t, i) => `${i + 1}. ${t}`).join('\n');
    const plan = (taskList: string, architecture = 'One utility.') =>
      `## Phase 0 - Stack Diagnosis\n\nDetected stack: Node.js, TypeScript, Jest (package.json).\n\n## Architecture\n\n${architecture}\n\n## Atomic Task List\n\n${taskList}\n\n## Risks & Verification\n\n- Gate: \`npm test\` passes before the PR.\n`;
    const sliceFirst = (markdown: string) =>
      validatePlanContract(markdown).violations.filter(
        (v) =>
          v.pillar === 'productionEthos' && v.message.includes('slice-first')
      );
    const fatals = (markdown: string) =>
      sliceFirst(markdown).filter((v) => v.severity === 'fatal');

    it('(a) a first task without the label is fatal under productionEthos', () => {
      const [first] = fatals(plan(numbered([NO_LABEL, GREEN])));
      expect(first).toBeDefined();
      expect(first.locus).toBe('Task 1');
    });

    it('(b) the second slice is checked too, and the violation names its task', () => {
      const tasks = [`[S1] ${RED}`, GREEN, `[S2] ${NO_LABEL}`, GREEN];
      expect(fatals(plan(numbered(tasks))).map((v) => v.locus)).toEqual([
        'Task 3',
      ]);
    });

    it('(c) a compliant plan has no fatal', () => {
      const report = validatePlanContract(
        plan(numbered([`[S1] ${RED}`, GREEN]))
      );
      expect(report.violations.filter((v) => v.severity === 'fatal')).toEqual(
        []
      );
    });

    it('(d) the exemption with documentation-only tasks gives one warn', () => {
      const markdown = plan(
        numbered([DOCS]),
        'Behaviour change: none. Documentation only.'
      );
      const found = sliceFirst(markdown);
      expect(found.map((v) => v.severity)).toEqual(['warn']);
      expect(found[0].message).toContain('Documentation only');
      expect(validatePlanContract(markdown).passesStructuralGate).toBe(true);
    });

    it('(e) the exemption with a task that names a code file is fatal', () => {
      const markdown = plan(
        numbered([GREEN]),
        'Behaviour change: none. Just a rename.'
      );
      expect(fatals(markdown)).toHaveLength(1);
    });

    it('(f) DL-010 (test after code) fails the structural gate on this check', () => {
      expect(fatals(getPlanBody('DL-010-test-after-code.md'))).toHaveLength(1);
    });

    it.each([
      'DL-006-too-many-loc.md',
      'DL-007-golden-pass.md',
      'DL-009-tier-refusal.md',
    ])('(g) %s still passes this check', (file) => {
      expect(sliceFirst(getPlanBody(file))).toEqual([]);
    });

    it('(h) a task after a level-3 sub-heading is still validated', () => {
      const taskList = `1. [S1] ${RED}\n\n### Follow-up\n\n2. Add \`formatCurrency\` in \`src/lib/currency.ts\`. Why <100 LOC: small.`;
      const missing = validatePlanContract(plan(taskList)).violations.find(
        (v) => v.locus === 'Task 2' && v.message.includes('Verification')
      );
      expect(missing).toBeDefined();
    });

    it('(i) a label that wraps across two lines is accepted', () => {
      const wrapped = RED.replace('Expected failure:', 'Expected\n   failure:');
      expect(sliceFirst(plan(numbered([`[S1] ${wrapped}`, GREEN])))).toEqual(
        []
      );
    });

    it('(j) an untagged task after a tagged one belongs to that slice', () => {
      const tasks = [`[S1] ${RED}`, NO_LABEL, GREEN];
      expect(sliceFirst(plan(numbered(tasks)))).toEqual([]);
    });

    it('(k) a slice-first task whose Verification runs no test is fatal', () => {
      const noTestRun = RED.replace(
        '`npx jest currency` fails',
        '`npx tsc` fails'
      );
      const [first] = fatals(plan(numbered([`[S1] ${noTestRun}`, GREEN])));
      expect(first?.message).toContain('runs a test');
    });

    it('(l) a generic expected failure is fatal', () => {
      const generic = RED.replace(
        /Expected failure: .*? yet\./,
        'Expected failure: the test fails.'
      );
      const [first] = fatals(plan(numbered([`[S1] ${generic}`, GREEN])));
      expect(first?.message).toContain('specific');
    });
  });

  // A plan in the format each planning skill documents must pass the contract
  // with no fatal and no warn. Set PLAN_FILE to validate any plan a planner
  // produced: PLAN_FILE=<plan.md> jest plan-contract -t planner
  describe("a plan in a skill's format", () => {
    it.each([
      ['planner plan passes the contract', 'planner-shape-plan.md'],
      ['quick plan passes the contract', 'quick-planner-shape-plan.md'],
    ])('%s', (_title, fixture) => {
      const file = process.env.PLAN_FILE
        ? path.resolve(process.env.PLAN_FILE)
        : path.join(__dirname, '__fixtures__', fixture);
      const report = validatePlanContract(fs.readFileSync(file, 'utf-8'));

      expect(report.violations).toEqual([]);
      expect(report.tasks.length).toBeGreaterThan(0);
    });
  });

  describe('defect-library README', () => {
    const libraryDir = path.join(
      __dirname,
      ...Array<string>(6).fill('..'),
      'defect-library'
    );
    const readme = fs.readFileSync(path.join(libraryDir, 'README.md'), 'utf-8');

    it('README has a section for every case file', () => {
      const ids = fs
        .readdirSync(path.join(libraryDir, 'plans'))
        .map((file) => /^(DL-\d+)-.*\.md$/.exec(file)?.[1])
        .filter((id): id is string => Boolean(id));
      const missing = ids.filter((id) => !readme.includes(`### ${id} `));
      expect(ids.length).toBeGreaterThanOrEqual(10);
      expect(missing).toEqual([]);
    });

    it('README names the slice-first check and its exemption line', () => {
      expect(readme).toContain('slice-first');
      expect(readme).toContain('Expected failure:');
      expect(readme).toContain('Behaviour change: none');
    });
  });
});
