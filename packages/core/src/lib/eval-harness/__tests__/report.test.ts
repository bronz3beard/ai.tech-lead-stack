import { buildGraph } from '../graph';
import { DETECTOR_LIMITS, priorityText, renderReport } from '../report';
import { discoverStack } from '../../stack/stack';
import { ladderV1, touchpoint } from './fixtures/inputs';

const chat = touchpoint();
const control = (rung: string) => ({
  id: `${rung}:x`,
  rung,
  file: null,
  evidence: 'e',
  attachedTo: [chat.id],
});
const input: Parameters<typeof buildGraph>[0] = {
  generatedAt: '2026-12-14T00:00:00Z',
  inventory: {
    mode: 'script-only',
    stack: discoverStack(['a.ts', 'b.py', 'c.py', 'go.mod']),
    filesRead: 3,
  },
  ladder: ladderV1,
  touchpoints: [chat],
  controls: [control('CL-TYPE'), control('CL-EVAL')],
  checks: [],
  sources: [
    {
      id: 'security-audit',
      status: 'ok',
      file: 'f.json',
      command: null,
      errors: [],
    },
    {
      id: 'clean-code',
      status: 'not-run',
      file: null,
      command: '/tls:clean-code-audit',
      errors: [],
    },
  ],
  findings: [
    {
      id: 'f1',
      source: 'security-audit',
      file: chat.file,
      category: 'c',
      severity: 'high',
      kind: 'judgement',
      evidence: 'e',
    },
  ],
  aiImpact: null,
  retroEntries: [],
  problems: [],
  unseenPrompts: new Set<string>(),
};
const graph = buildGraph(input);
const kinds = new Map([
  ['CL-CAPABILITY', 'computational-guide'],
  ['CL-TYPE', 'computational-guide'],
  ['CL-TEST', 'computational-sensor'],
  ['CL-GATE', 'computational-sensor'],
  ['CL-EVAL', 'computational-sensor'],
  ['CL-JUDGE', 'inferential-sensor'],
  ['CL-HUMAN', 'human'],
] as const);
const report = renderReport({ graph, kinds });
const gapRows = report
  .split('\n')
  .filter((l) => l.startsWith(`| 1 |`) || l.startsWith(`| 2 |`));

describe('priorityText', () => {
  it('prints a lower bound with its unknown inputs, an exact value bare', () => {
    const p = {
      priority: 4,
      lowerBound: true,
      unknownInputs: ['exposure:clean-code'],
    };
    expect(priorityText(p)).toBe('≥ 4 (unknown: exposure:clean-code)');
    expect(priorityText({ ...p, priority: 1 / 3, lowerBound: false })).toBe(
      '0.33'
    );
  });
});

describe('renderReport', () => {
  it('opens with the stack and names what is not parsed', () => {
    expect(graph.stack.map((l) => l.id)).toEqual([
      'python',
      'typescript-javascript',
      'go',
    ]);
    const stack = report.slice(
      report.indexOf('## Stack'),
      report.indexOf('## 1.')
    );
    expect(stack).toContain('| Python | 2 | no manifest | SDK rules |');
    expect(stack).toContain('| Go | 0 | manifests: go.mod | SDK rules |');
    expect(stack).toContain(
      'Not parsed: Python (2 files). Touchpoints there are found by fixed rules, and the controls marked ? are unknown, not absent.'
    );
    const bare = buildGraph({
      ...input,
      inventory: { mode: 'script-only', stack: [], filesRead: 0 },
    });
    expect(renderReport({ graph: bare, kinds })).toContain(
      'No code files or manifests found.'
    );
  });

  it('shows every gap with its failure mode, cheapest control and effort', () => {
    expect(gapRows).toHaveLength(2);
    for (const g of graph.gaps) {
      const line = gapRows.find((l) => l.includes(`| ${g.requirement} |`));
      expect(line).toContain(g.failureMode);
      expect(line).toContain(g.cheapestControl);
      expect(line).toContain(`| ${g.effort} |`);
      expect(line).toContain(`| ${chat.file}:${chat.line} |`);
    }
    expect(gapRows.find((l) => l.includes('CL-JUDGE'))).toContain(
      'Open-ended text has no single reference output'
    );
  });

  it('prints a lower-bound priority with its unknown inputs, never bare', () => {
    expect(report).not.toMatch(/\| 6 \|/);
    expect(
      gapRows.every((l) => l.includes('≥ 6 (unknown: exposure:clean-code)'))
    ).toBe(true);
  });

  it('marks rungs by kind in the coverage matrix', () => {
    expect(report).toContain(
      '| CL-TYPE ✓ | CL-GATE ✗, CL-EVAL ✓ | CL-JUDGE ✗ | · |'
    );
    expect(report).toContain('CL-CAPABILITY (proposed)');
  });

  it('has no model text, and lists sources and the detector limits', () => {
    expect(report).not.toContain('<!-- model:');
    expect(report).toContain(
      '| clean-code | not-run | /tls:clean-code-audit |'
    );
    expect(report).toContain('a step that may run the test but need not');
    expect(report).toContain(
      '| Stack discovery | extensions outside the fixed lists'
    );
    expect(report).toContain('CI other than GitHub Actions');
    for (const detector of [
      'Provider hosts',
      'SDK rules',
      'Comment and string skipping',
      'Tests in other languages',
      'Keys and model ids',
    ])
      expect(report).toContain(`| ${detector} | `);
  });
});

/** What a reader has to know about a tick, a gap and a `?` of these checks. */
describe('the detector limits', () => {
  const missed: [string, string[]][] = [
    [
      'Safeguards',
      [
        'retries or budgets under other names',
        'a limit beside a raw value or a system text that is not written in the code',
        'a limited list that is changed or given to a function',
        'a limit in a function of the project',
        'a cut by hand (`slice`, `substring`, `splice`, `Math.min`, a condition on the length)',
        'a function of a package that gets the text',
        'a cut by hand in the caller',
        'a loop that need not run the call again (over data, or left at the first failure)',
        'an answer or a stream that the retry does not wait for',
        'the function around it calls itself, is given to a function that is not known to run it once, or is called again in a `catch` or a loop',
        'a name, an option or a decorator says `retry`, `backoff` or `attempts`',
        'a retry that runs once (`retries: 0`, `i < 1`)',
        'a retry more than three functions away from the call',
      ],
    ],
    [
      'Answer checks',
      [
        'a `.parse` whose schema is not traced to zod or valibot (ajv, yup and joi',
        'a schema that takes anything (`z.any()`)',
        'a check by hand (`Array.isArray`, `instanceof`',
        'an answer given to another function of a package',
        'a function of the project between the answer and its check',
        'a raw answer that is also saved, returned or given to a function',
        'a failed check that is only logged',
        'an answer kept in a property',
      ],
    ],
    [
      'Small-model class',
      [
        'a model that is imported, passed in or held in a `let`, a setting without a default in the code, and a key of the project (`pick("fast")`)',
        '`?` where the name of a small model is written but is not known to be the id that is used: given to a function of the project or to a package that no `package.json` lists, in a condition, or behind a setting (`process.env.MODEL ?? "gpt-4o-mini"`)',
      ],
    ],
    [
      'Prompt checks elsewhere',
      [
        'a `.sh` file behind a program that may not run it (`docker`, `ssh`)',
        'an eval that names only the folder',
        'a script whose program is built or downloaded into a folder other than',
      ],
    ],
    [
      'CI gate',
      [
        'CI other than GitHub Actions is named, not read',
        'a condition, a lost failure, another path or flag, `make test`, `nx test`',
        'a runner outside the fixed list whose command and script say nothing of tests',
        'an alias import outside the test show as absent',
      ],
    ],
  ];
  const slow: [string, string[]][] = [
    ['Agent CLI', ['8,000 command lists in one file take about 9 s']],
  ];
  const wrongTicks: [string, string[]][] = [
    ['Safeguards', ['a listed name that does not actually bound the input']],
    ['Answer checks', ['a schema that says little (`z.object({})`']],
    ['Small-model class', ['a key that a package of another repository takes']],
    [
      'CI gate',
      ['the config of a runner is not read', 'a `branches` filter with `main`'],
    ],
    [
      'Python tests and CI',
      ['the step need not run that test (`pytest other/`);'],
    ],
  ];
  const cell = (detector: string, column: number) =>
    DETECTOR_LIMITS.find(([name]) => name === detector)![column];

  it.each(missed)('say what %s misses', (detector, claims) => {
    for (const claim of claims) expect(cell(detector, 1)).toContain(claim);
  });
  it.each(slow)('say when %s is slow', (detector, claims) => {
    for (const claim of claims) expect(cell(detector, 1)).toContain(claim);
  });
  it.each(wrongTicks)('say what %s ticks wrongly', (detector, claims) => {
    for (const claim of claims) expect(cell(detector, 2)).toContain(claim);
  });
});

describe('renderReport with model passes (full mode)', () => {
  const pass = {
    schemaVersion: 1 as const,
    touchpointId: chat.id,
    promptSha256: 'a'.repeat(64),
    failureMode: 'Model wording.',
  };

  it('puts a merged pass only inside its model markers, after the template rows', () => {
    const text = renderReport({
      graph,
      kinds,
      passes: { merged: [pass], dropped: [] },
    });
    const block = text.slice(
      text.indexOf(`<!-- model:${chat.id} -->`),
      text.indexOf('<!-- /model -->')
    );
    expect(block).toContain('Model wording.');
    expect(text.split('Model wording.')).toHaveLength(2);
    expect(text).toContain('cannot see whether the agent host used tools');
    expect(gapRows.every((row) => text.includes(row))).toBe(true);
  });

  it('lists passes dropped after one retry and keeps their template text', () => {
    const text = renderReport({
      graph,
      kinds,
      passes: { merged: [], dropped: ['x-1234abcd.json'] },
    });
    expect(text).not.toContain('<!-- model:');
    expect(text).toContain(
      'Model passes dropped after one retry (template text kept): `x-1234abcd.json`'
    );
  });
});
