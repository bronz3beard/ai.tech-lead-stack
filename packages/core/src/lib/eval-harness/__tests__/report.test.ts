import { buildGraph } from '../graph';
import { passTargets } from '../model-pass';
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
/** The numbered entries of a report, three lines each. */
const entriesOf = (text: string) => {
  const lines = text.slice(0, text.indexOf('\n## Stack')).split('\n');
  return lines.flatMap((line, i) =>
    /^\d+\. /.test(line) ? [lines.slice(i, i + 3)] : []
  );
};
const entries = entriesOf(report);

describe('priorityText', () => {
  it('prints a lower bound with its unknown inputs, an exact value bare', () => {
    const p = {
      priority: 4,
      lowerBound: true,
      unknownInputs: ['control:CL-GATE'],
    };
    expect(priorityText(p)).toBe('≥ 4 (unknown: control:CL-GATE)');
    expect(priorityText({ ...p, unknownInputs: [] })).toBe('≥ 4');
    expect(priorityText({ ...p, priority: 1 / 3, lowerBound: false })).toBe(
      '0.33'
    );
  });
});

describe('renderReport', () => {
  it('opens with at most ten entries, on one screen, and counts the rest', () => {
    const places = Array.from({ length: 30 }, (_, i) =>
      touchpoint({
        id: `packages/some-service/src/features/area-${i}/server/tools.ts#mcp-tools:1`,
        file: `packages/some-service/src/features/area-${i}/server/tools.ts`,
        line: 120 + i,
        class: 'mcp-tool-surface',
      })
    );
    const many = buildGraph({
      ...input,
      inventory: {
        ...input.inventory,
        unreadAi: places.map(({ file }) => ({
          file: file.replace('tools.ts', 'agent.ts'),
          names: ['@aws-sdk/client-bedrock-agent-runtime'],
        })),
      },
      touchpoints: places,
      controls: [
        { ...control('CL-GATE'), attachedTo: places.map((t) => t.id) },
      ],
      notes: places.map((t) => ({
        touchpointId: t.id,
        rung: 'CL-TYPE',
        state: 'absent' as const,
        evidence: [1, 2, 3, 4, 5].map((n) => `handleTool${n} ${t.file}:${n}`),
      })),
    });
    const text = renderReport({ graph: many, kinds });
    const top = text.slice(0, text.indexOf('## Stack'));
    expect(entriesOf(text)).toHaveLength(10);
    expect(top.split('\n').length).toBeLessThanOrEqual(45);
    expect(Buffer.byteLength(top)).toBeLessThanOrEqual(6000);
    expect(top).toContain('The first 10 of 30 entries, with 10 of 30 gaps.');
  });

  it('says in one line how many places need what, and maps them by folder', () => {
    const at = (id: string, over: Parameters<typeof touchpoint>[0] = {}) =>
      touchpoint({ id, file: `${id}.ts`, ...over });
    const places = [
      at('src/a'), // lacks an eval, a judge and a schema check
      at('src/b'), // the same, and its gate is unknown
      at('lib/c', { class: 'structured-output', blast: 0 }), // lacks a schema check
      at('lib/d', { class: 'structured-output', blast: 0 }), // has it
    ];
    const mixed = buildGraph({
      ...input,
      touchpoints: places,
      controls: [
        { ...control('CL-GATE'), attachedTo: ['src/a'] },
        { ...control('CL-TYPE'), attachedTo: ['lib/d'] },
      ],
      notes: [
        {
          touchpointId: 'src/b',
          rung: 'CL-GATE',
          state: 'unknown',
          evidence: ['x.test.ts'],
        },
      ],
    });
    const text = renderReport({ graph: mixed, kinds });
    expect(text.split('\n')[2]).toBe(
      'AI is used in 4 places: 2 need an eval, 3 need a harness check, and at 1 a check could not be told.'
    );
    expect(text.split('\n')[3]).toBe(
      'One place can be in more than one of these groups.'
    );
    const map = text.slice(
      text.indexOf('## Where AI is used'),
      text.indexOf('## What the names mean')
    );
    expect(text.indexOf('## Stack')).toBeLessThan(text.indexOf(map));
    expect(map.split('\n').filter((l) => l.startsWith('| `'))).toEqual([
      '| `lib` | answer in a fixed shape | 2 | 1 × shape check | harness check: 1 × shape check | · |',
      '| `src` | free text answer | 2 | 1 × check on every pull request | harness check: 2 × shape check; eval: 2 × eval with known cases, 2 × scoring by a second model | 1 × check on every pull request |',
    ]);
    const one = buildGraph({ ...input, controls: [] });
    expect(renderReport({ graph: one, kinds }).split('\n')[2]).toBe(
      'AI is used in 1 place: 1 needs an eval, 1 needs a harness check, and at 0 a check could not be told.'
    );
  });

  it('then shows the stack and names what is not parsed', () => {
    expect(graph.stack.map((l) => l.id)).toEqual([
      'python',
      'typescript-javascript',
      'go',
    ]);
    const stack = report.slice(
      report.indexOf('## Stack'),
      report.indexOf('## Where AI is used')
    );
    expect(stack).toContain('| Python | 2 | no manifest | SDK rules |');
    expect(stack).toContain('| Go | 0 | `manifests: go.mod` | SDK rules |');
    expect(stack).toContain(
      '\n\nIn Python (2 files) the script confirms the checks that it can follow. Where it cannot, it says "could not tell" and names the file.\n\n'
    );
    const lua = {
      ...graph.stack[0],
      id: 'other-code',
      label: 'Other code',
      files: 1,
      coverage: 'signals' as const,
    };
    const go = { ...graph.stack[2], files: 3 };
    const more = { ...graph, stack: [...graph.stack.slice(0, 2), go, lua] };
    const text = renderReport({ graph: more, kinds });
    expect(text).toContain('\n\nIn Python (2 files), Go (3 files) the script');
    expect(text).toContain(
      ' In Other code (1 file) it only looks for the addresses of AI providers and for agent commands.\n\n'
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
    expect(entries).toHaveLength(2);
    for (const g of graph.gaps) {
      const [head, why, fix] = entries.find((e) =>
        e[0].includes(`\`${g.requirement}\``)
      )!;
      expect(head).toContain('in `src` · 1 place');
      expect(head).toContain(
        g.effort === 'S' ? 'small effort' : 'large effort'
      );
      expect(why).toContain(g.failureMode);
      expect(why).toContain(
        `[\`chat.ts:${chat.line}\`](../../../../${chat.file}#L${chat.line})`
      );
      expect(fix).toContain(g.cheapestControl);
    }
    const [gate, judge] = ['CL-GATE', 'CL-JUDGE'].map((id) =>
      entries.find((e) => e[0].includes(id))!
    );
    expect(gate[0]).toContain('Needs a harness check');
    expect(judge[0]).toContain('Needs an eval');
    expect(judge[1]).toContain(
      'Open-ended text has no single reference output'
    );
    expect(report).toContain(
      'All 2 gaps, in 2 entries. [graph.json](graph.json) lists every gap'
    );
  });

  it('links a file whose folders have brackets or spaces', () => {
    const odd = touchpoint({ file: 'app/(chat)/[id]/my page.ts', line: 7 });
    const text = renderReport({
      graph: buildGraph({ ...input, touchpoints: [odd], controls: [] }),
      kinds,
    });
    expect(text).toContain(
      '[`my page.ts:7`](../../../../app/%28chat%29/%5Bid%5D/my%20page.ts#L7)'
    );
  });

  it.each([
    ['a src/a.ts:1', 'a a.ts:1'],
    ['b src/lib/b.ts:2', 'b src/lib/b.ts:2'],
    ['c lib/src/c.ts:3', 'c lib/src/c.ts:3'],
  ])('leaves the folder out only for a file right in it: %s', (item, shown) => {
    const server = touchpoint({ class: 'mcp-tool-surface' });
    const text = renderReport({
      graph: buildGraph({
        ...input,
        touchpoints: [server],
        controls: [],
        notes: [
          {
            touchpointId: server.id,
            rung: 'CL-TYPE',
            state: 'absent',
            evidence: [item],
          },
        ],
      }),
      kinds,
    });
    expect(text).toContain(`#L1), \`${shown}\`.  \n`);
  });

  it('prints a lower-bound priority as one, and says once which audits did not run', () => {
    expect(report).not.toMatch(/priority 6\b|\| 6 \|/);
    expect(entries.every(([head]) => head.includes('priority ≥ 6'))).toBe(true);
    expect(report).toContain('| ≥ 6 |');
    expect(report).not.toContain('exposure:');
    const why = report.split('\n').filter((l) => l.startsWith('≥ marks'));
    expect(why).toHaveLength(1);
    expect(why[0]).toContain('can only rise');
    expect(why[0]).toContain('`/tls:clean-code-audit`');
    expect(why[0]).not.toContain('/tls:security-audit');
  });

  it('lists what could not be told, with a file to open for each', () => {
    const server = touchpoint({ class: 'mcp-tool-surface' });
    const gate = (rungs: string[]) =>
      renderReport({
        graph: buildGraph({
          ...input,
          touchpoints: [server],
          controls: rungs.map((rung) => control(rung)),
          notes: [
            {
              touchpointId: server.id,
              rung: 'CL-GATE',
              state: 'unknown',
              evidence: ['scripts/smoke.test.ts', 'x.test.ts'],
            },
          ],
        }),
        kinds,
      });
    const text = gate([]);
    const section = text.slice(
      text.indexOf('## Could not tell'),
      text.indexOf('## Where AI is used')
    );
    expect(section).toContain('1 check at 1 place');
    expect(section).toContain(
      '| check on every pull request (`CL-GATE`) | [Test this file on every pull request](#test-this-file-on-every-pull-request) | `src` | tools for an AI | 1 | `scripts/smoke.test.ts` and 1 more |'
    );
    // With nothing else missing, the first screen still points to it.
    expect(gate(['CL-TYPE'])).toContain(
      '\nNo gap was found, but 1 place has a check that could not be told. See [Could not tell](#could-not-tell).\n'
    );
    const all = gate(['CL-TYPE', 'CL-GATE']);
    expect(all).toContain('\nNo gap was found.\n');
    expect(all).not.toContain('## Could not tell');
  });

  it('says beside the file to open why it is no proof', () => {
    const openIn = (evidence: string) => {
      const text = renderReport({
        graph: buildGraph({
          ...input,
          controls: [control('CL-TYPE')],
          notes: [
            {
              touchpointId: chat.id,
              rung: 'CL-EVAL',
              state: 'unknown',
              evidence: [evidence, 'z.ts'],
            },
          ],
        }),
        kinds,
      });
      const row = text.split('\n').find((l) => l.includes('and 1 more |'));
      return row?.split(' | ').at(-1);
    };
    expect(openIn('evals/run.ts: its model is faked')).toBe(
      '`evals/run.ts` (its model is faked) and 1 more |'
    );
    expect(openIn('evals/run.ts')).toBe('`evals/run.ts` and 1 more |');
    // A name of the project never becomes text of the report.
    expect(openIn('a: [b](c).ts')).toBe('`a: [b](c).ts` and 1 more |');
  });

  it('lists every eval to add after the stack, and says so in the count', () => {
    const at = (file: string, over: Parameters<typeof touchpoint>[0] = {}) =>
      touchpoint({ id: file, file, blast: 0, ...over });
    const prompts = Array.from({ length: 12 }, (_, i) =>
      at(`p/${i}.md`, { class: 'prompt' })
    );
    const text = (touchpoints: ReturnType<typeof at>[]) =>
      renderReport({
        graph: buildGraph({
          ...input,
          touchpoints,
          controls: ['CL-TYPE', 'CL-GATE'].map((rung) => ({
            ...control(rung),
            attachedTo: prompts.map((t) => t.id),
          })),
          notes: [
            {
              touchpointId: 'p/0.md',
              rung: 'CL-EVAL',
              state: 'unknown',
              evidence: ['evals/all.mjs'],
            },
          ],
        }),
        kinds,
      });
    const server = at('s/s.ts', { class: 'mcp-tool-surface' });
    const mixed = text([...prompts, at('src/x.ts'), server]);
    const section = mixed.slice(
      mixed.indexOf('## Evals to add'),
      mixed.indexOf('## Where AI is used')
    );
    expect(mixed.indexOf('## Stack')).toBeLessThan(mixed.indexOf(section));
    const rows = section.split('\n').filter((l) => l.startsWith('| [`'));
    expect(rows).toHaveLength(13); // every one of them, not a count
    expect(rows[11]).toBe(
      '| [`src/x.ts:1`](../../../../src/x.ts#L1) | free text answer | [Add an eval for this call](#add-an-eval-for-this-call) (`CL-EVAL`); [Measure a judge against answers a person has marked](#measure-a-judge-against-answers-a-person-has-marked) (`CL-JUDGE`) |'
    );
    expect(rows[12]).toBe(
      '| [`p/0.md:1`](../../../../p/0.md#L1) | prompt file | [Add an eval script whose entry file names this prompt file and checks reference cases](#add-an-eval-script-whose-entry-file-names-this-prompt-file-and-checks-reference-cases) (`CL-EVAL`) | `evals/all.mjs` |'
    );
    expect(section).toContain('**Not found** at 12 places');
    expect(section).toContain('**Not proven** at 1 place');
    expect(mixed).not.toContain('## Could not tell');
    expect(mixed).toContain('All 2 ranked gaps, in 2 entries.');
    expect(mixed).toContain(
      'The other 13 gaps are [evals to add](#evals-to-add).'
    );
    const evalsOnly = text(prompts);
    expect(evalsOnly).toContain(
      '\nNothing to rank: all 11 gaps are [evals to add](#evals-to-add).\n'
    );
    expect(evalsOnly).not.toContain('≥ marks');
    expect(text([prompts[0]])).toContain(
      'No gap was found, but 1 place has a check that could not be told. See [Evals to add](#evals-to-add).'
    );
    expect(report).not.toContain('## Evals to add');
  });

  it('marks every check of a place, by who or what checks', () => {
    expect(report).toContain(
      '| shape check ✓ | check on every pull request ✗, eval with known cases ✓ | scoring by a second model ✗ | · |'
    );
    expect(report).toContain('| limit on what the AI may do (proposed) |');
  });

  it('prints an id as code, so that a name such as __init__ stays whole', () => {
    const file = 'app/__init__.py';
    const text = renderReport({
      graph: buildGraph({
        ...input,
        touchpoints: [touchpoint({ id: `${file}#openai:1`, file })],
        checks: [{ id: 'P15', subject: file, computed: false, detail: 'x' }],
        controls: [],
      }),
      kinds,
    });
    const matrix = text.slice(text.indexOf('## Every place, check by check'));
    expect(matrix).toContain(`| \`${file}#openai:1\` | free text answer |`);
    expect(matrix).toContain(`| agreement with a person | \`${file}\` |`);
  });

  it('has no model text, and lists sources and the detector limits', () => {
    expect(report).not.toContain('<!-- model:');
    expect(report).toContain(
      '| clean-code | not-run | `/tls:clean-code-audit` |'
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
        'a condition on the length counts only as `if (doc.length > 8000) throw …` (or `return`) before the call, for a text that is sent as it is',
        'a function of a package that gets the text',
        'in a caller more than three functions away',
        'a caller that limits other data or cuts this input by hand (`ask(doc.slice(0, MAX))`)',
        'a function that gets the input when the code may stop by what it says (`if (!isShort(doc)) return`, `assertShort(doc)`)',
        'the parts that a function made of it (`for (const part of split(doc))`)',
        'a listed name of the project that does not surely cut (`truncate` that only trims, or whose limit is not given)',
        'a loop that need not run the call again (over data, or left at the first failure)',
        'an answer or a stream that the retry does not wait for',
        'the function around it calls itself, is given to a function that is not known to run it once, or is called again in a `catch` or a loop',
        'a name, an option or a decorator says `retry`, `backoff` or `attempts`',
        'a retry that runs once (`retries: 0`, `i < 1`), that a condition on the error or an option beside counts and delays (`shouldRetry`) may end',
        'a repair option that is a flag, that gives nothing back or that is not read',
        'a retry more than three functions away from the call',
      ],
    ],
    [
      'Answer checks',
      [
        'a `.parse` whose schema is not traced to zod or valibot (ajv, yup and joi',
        'a schema that may take anything (`z.any()`, `jsonSchema(…)` without `validate`)',
        'one whose `validate` never says no (`success: true` on every way)',
        'a `json_schema` format of OpenAI without `strict: true`',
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
        'a model that is passed in without a default or held in a `let`, a setting without a default in the code, and a model that a method of another object gives (`models.get("fast")`) or a file that is no code names',
        '`?` where the name of a small model is written but is not known to be the id that is used: given to a function of the project or given back by it, given to a package that no `package.json` lists, in a condition, as the default of a parameter, or behind a setting (`MODEL ?? "gpt-4o-mini"`)',
        '`?` too for a model at an address that the code does not tell (`createOllama({ baseURL: settings.url })`), unless only its maker runs it (`gpt-5`)',
      ],
    ],
    [
      'Calls in other languages',
      [
        'one for a whole web server, in a base class or in a database model (`ticket.body` of a value without a type)',
        'a caller that is a template, a notebook, code in another language or a file named as an eval (the missing control shows as absent)',
        'a type, a helper or a mark (`@guarded`) from another file gives `?`',
        'a call or an answer in one branch that is checked after it',
        '`json_schema` without `strict: true` and without a check in the code',
        'an answer that goes to a function of another file (second try)',
      ],
    ],
    [
      'Agent CLI',
      [
        'in a file that starts nothing, a command that ends with its prompt flag',
        'the file is then named under "What I could not see"',
      ],
    ],
    [
      'Provider hosts',
      [
        'a host without a path in a plain list, or under a path that starts like none of its own (`/docs`), in a file that has no path to call',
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
        'an alias import without `paths` in a `tsconfig.json`',
      ],
    ],
  ];
  const slow: [string, string[]][] = [
    ['Agent CLI', ['8,000 command lists in one file take about 9 s']],
  ];
  const wrongTicks: [string, string[]][] = [
    ['Provider hosts', ['one in a list that a call makes (`Set.of(']],
    [
      'Safeguards',
      [
        'a listed name of a package that does not actually bound the input',
        'a length that is more than the model can read',
      ],
    ],
    ['Answer checks', ['a schema that says little (`z.object({})`']],
    ['Small-model class', ['a key that a package of another repository takes']],
    [
      'CI gate',
      [
        'what the settings of a runner start (`globalSetup`, a plugin) is not read',
        'a `branches` filter with `main`',
      ],
    ],
    [
      'Calls in other languages',
      ['a size limit that is larger than what the model can read'],
    ],
    [
      'Checks in other languages',
      ['a test that gives only a text too short to come to the call'],
    ],
    [
      'Python tests and CI',
      [
        'a way out before the call that hangs on something other than an empty value',
        'a method of the same name on an object whose class is not written',
        '`python_functions` or `python_classes` in the settings',
        'a function of a library that skips the test and whose name does not say so',
      ],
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
    schemaVersion: 2 as const,
    touchpointId: chat.id,
    promptSha256: 'a'.repeat(64),
    verdict: 'true' as const,
    quote: 'const reply = await chat();',
  };

  const first = (text: string) => text.slice(0, text.indexOf('\n## Stack'));

  it('puts a merged pass right under its entry, only inside its model markers', () => {
    const text = renderReport({
      graph,
      kinds,
      passes: { merged: [pass], refused: [], old: [] },
    });
    const { requirement } = passTargets(graph)[0].gap;
    const lines = first(text).split('\n');
    const at = lines.findIndex((l) => l.includes(`(\`${requirement}\`)`));
    expect(lines[at + 2]).toMatch(/^ {3}Fix: .* {2}$/);
    expect(lines[at + 3]).toBe(
      `   Model check of \`${chat.file}:${chat.line}\`, advice only: the gap is <!-- model:${chat.id} -->**true**, \`${pass.quote}\`<!-- /model -->`
    );
    expect(text.split(pass.quote)).toHaveLength(2);
    expect(text).toContain('## Model checks (full mode)');
    expect(text).toContain('changes no gap and no priority');
    expect(text).toContain('cannot see whether the agent host used tools');
  });

  it('keeps the entries, their order and priorities of the script-only report', () => {
    const text = renderReport({
      graph,
      kinds,
      passes: { merged: [pass], refused: [], old: [] },
    });
    const without = first(text)
      .split('\n')
      .filter((l) => !l.startsWith('   Model check of '));
    expect(without.map((l) => l.trimEnd())).toEqual(
      first(report)
        .split('\n')
        .map((l) => l.trimEnd())
    );
  });

  it('writes out unseen characters of the line it quotes', () => {
    const quote = 'a\u202eb<T>\u200b';
    const text = renderReport({
      graph,
      kinds,
      passes: { merged: [{ ...pass, quote }], refused: [], old: [] },
    });
    expect(text).toContain('**true**, `a\\u202eb<T>\\u200b`<!-- /model -->');
  });

  it('shows a verdict as advice, with the line it quotes', () => {
    const quote = 'const a = `${b}` ?? ``;';
    const text = renderReport({
      graph,
      kinds,
      passes: {
        merged: [{ ...pass, verdict: 'false', quote }],
        refused: [],
        old: [],
      },
    });
    expect(text).toContain(
      `**false**, \`\`\` ${quote} \`\`\`<!-- /model -->. The check may be there already: look at this line before you build.`
    );
    const unsure = renderReport({
      graph,
      kinds,
      passes: {
        merged: [{ ...pass, verdict: 'unsure', quote: undefined }],
        refused: [],
        old: [],
      },
    });
    expect(unsure).toMatch(/-->\*\*unsure\*\*<!-- \/model -->$/m);
  });

  describe('a folder whose name holds HTML and Markdown', () => {
    const odd = 'c--> <img src=x onerror=1>\n# `Boo';
    /** Every part of the report that prints a path or an id. */
    const reportFor = (folder: string) => {
      const at = (name: string) => {
        const file = `${folder}/${name}.ts`;
        return touchpoint({ id: `${file}#generateText:1`, file });
      };
      const [first, second, third] = ['a', 'b', 'c'].map(at);
      const note = (touchpointId: string, state: 'absent' | 'unknown') => ({
        touchpointId,
        rung: 'CL-TYPE',
        state,
        evidence: [`${folder}/open.ts:3`, `read ${folder}/more.ts:4`],
      });
      return renderReport({
        graph: buildGraph({
          ...input,
          inventory: {
            ...input.inventory,
            stack: discoverStack([`${folder}/a.ts`, `${folder}/go.mod`]),
          },
          touchpoints: [first, second, { ...third, blast: 0 }],
          controls: [],
          notes: [note(first.id, 'absent'), note(second.id, 'unknown')],
          checks: [
            {
              id: 'P15',
              subject: `${folder}/judge.ts`,
              computed: false,
              detail: `${folder}/labels.jsonl is missing`,
            },
          ],
          problems: [`${folder}/package.json: not parsed (not JSON)`],
          sources: [
            {
              id: 'clean-code',
              status: 'invalid',
              file: `${folder}/findings.json`,
              command: null,
              errors: [`Unrecognized key: ${folder}`],
            },
          ],
          aiImpact: {
            generatedAt: '2026-12-13',
            sufficient: true,
            gitDeltas: [folder, 'commitsPerWeek'],
          },
        }),
        kinds,
        passes: {
          merged: [{ ...pass, touchpointId: first.id }],
          refused: [`${folder}.json`],
          old: [`${folder}.old.json`],
        },
      });
    };

    it('adds no tag, no comment end, no code span and no line', () => {
      const marks = (text: string) => text.match(/[<>`]|\n(?:#+ )?/g);
      // A quote in a path gets no code either, so both reports have the same parts.
      expect(marks(reportFor(odd))).toEqual(marks(reportFor("it's")));
    });

    it('stands in no prose, where a picture, a link or bold text would show', () => {
      const name =
        '![EVIL](https://EVIL.example)/[EVIL](javascript:EVIL)/**EVIL**';
      const prose = reportFor(name)
        .replace(/^```[^]*?^```$/gm, '')
        .split(/<!--[^]*?-->/)
        .join('')
        .replace(/`[^`\n]+`/g, 'code')
        .replace(/\[code\]\([^()\s]+\)/g, 'link');
      expect(prose.split('\n').filter((l) => l.includes('EVIL'))).toEqual([]);
    });

    it.each([
      ['a turned text direction', 'bi\u202egnp', 'bi\\u202egnp'],
      ['a character of no width', 'zero\u200bwidth', 'zero\\u200bwidth'],
      ['a line separator', 'two\u2028lines', 'two\\u2028lines'],
      ['a tag of two code units', 'x\u{e0041}y', 'x\\udb40\\udc41y'],
    ])('writes out %s, and its link opens the file', (_label, name, shown) => {
      const text = reportFor(name);
      expect(text).toContain(`in \`${shown}\` ·`);
      expect(text).not.toMatch(/[\p{Cf}\p{Zl}]/u);
      const [, url] = /\[`a\.ts:1`\]\((.*?)#L1\)/.exec(text) ?? [];
      expect(decodeURIComponent(url)).toBe(`../../../../${name}/a.ts`);
    });

    it('is still readable, and its link opens the file', () => {
      const shown =
        'c--\\u003e \\u003cimg src=x onerror=1\\u003e\\u000a# \\u0060Boo';
      const text = reportFor(odd);
      expect(text).toContain(`<!-- model:${shown}/a.ts#generateText:1 -->**`);
      const [, url] = /\[`a\.ts:1`\]\((.*?)#L1\)/.exec(text) ?? [];
      expect(decodeURIComponent(url)).toBe(`../../../../${odd}/a.ts`);
    });
  });

  it('ranks by the real names, as the graph and the prompts do', () => {
    const touchpoints = ['x<', 'xA', 'xB', 'xC', 'xD', 'xE'].map((folder) =>
      touchpoint({
        id: `${folder}/a.ts#generateText:1`,
        file: `${folder}/a.ts`,
      })
    );
    const own = buildGraph({ ...input, touchpoints, controls: [] });
    const asked = passTargets(own).map((t) => t.touchpointId);
    const text = renderReport({
      graph: own,
      kinds,
      passes: {
        merged: asked.map((touchpointId) => ({ ...pass, touchpointId })),
        refused: [],
        old: [],
      },
    });
    expect(asked[0]).toBe('x</a.ts#generateText:1');
    expect(text.match(/<!-- model:\S+ -->/g)).toHaveLength(asked.length);
    expect(entriesOf(text)[0][0]).toContain('in `x\\u003c` ·');
  });

  it('lists the answers it left out, each with the true reason', () => {
    const lines = (refused: string[], old: string[]) =>
      renderReport({ graph, kinds, passes: { merged: [], refused, old } })
        .split('\n')
        .filter((line) => /^Answers|<!-- model:/.test(line));
    const twice = 'Answers refused twice and left out: `x-1234abcd.json`';
    const earlier =
      'Answers left from an earlier run, for a place that is no longer asked about: `y-1234abcd.json`';
    expect(lines(['x-1234abcd.json'], [])).toEqual([twice]);
    expect(lines([], ['y-1234abcd.json'])).toEqual([earlier]);
    expect(lines(['x-1234abcd.json'], ['y-1234abcd.json'])).toEqual([
      twice,
      earlier,
    ]);
    expect(lines([], [])).toEqual([]);
  });
});

describe('files that use AI in a way the script cannot read', () => {
  const FILES = [
    { file: 'cs/A.cs', names: ['Microsoft.Extensions.AI'] },
    { file: 'py/b.py', names: ['langchain', 'pydantic-ai'] },
    { file: 'ts/c.ts', names: ['images.generate'] },
    { file: 'ts/d.ts', names: ['@langchain/openai'] },
    { file: 'ts/e.ts', names: ['@mastra/core'] },
  ];
  const SEE = 'See [What I could not see](#what-i-could-not-see).';
  /** The report up to the stack, for `places` and these files. */
  const topOf = (
    unreadAi: typeof FILES,
    over: Partial<typeof input> = { touchpoints: [], controls: [] }
  ) => {
    const text = renderReport({
      graph: buildGraph({
        ...input,
        ...over,
        inventory: { ...input.inventory, unreadAi },
      }),
      kinds,
    });
    return text.slice(0, text.indexOf('\n## Stack'));
  };
  const allMet = {
    controls: ['CL-TYPE', 'CL-EVAL', 'CL-GATE', 'CL-JUDGE'].map(control),
    touchpoints: [touchpoint({ blast: 0 })],
  };

  it('opens with them when no place was found, and claims no all-clear', () => {
    const top = topOf(FILES);
    expect(top.split('\n')[2]).toBe(
      `5 files use AI in a way this script cannot read: \`cs/A.cs\` (\`Microsoft.Extensions.AI\`), \`py/b.py\` (\`langchain\`), \`ts/c.ts\` (\`images.generate\`) and 2 more. That use was not checked. ${SEE} No other place that uses AI was found.`
    );
    expect(top).toMatch(
      /\nNothing was checked, so a missing eval or harness check in these 5 files would not show here\.$/m
    );
    expect(top).not.toContain('No gap was found.');
    expect(top).not.toContain('\nNo place that uses AI was found.');
  });

  it('says it for one file', () => {
    const top = topOf(FILES.slice(0, 1));
    expect(top).toContain(
      '\n1 file uses AI in a way this script cannot read: `cs/A.cs` (`Microsoft.Extensions.AI`). That use was not checked. '
    );
    expect(top).toContain('harness check in this file would');
  });

  it('adds one line when places were found too, before what to build', () => {
    const lines = topOf(FILES.slice(0, 2), {}).split('\n');
    expect(lines[2]).toMatch(/^AI is used in 1 place: /);
    expect(lines[3]).toMatch(/^One place can be in more .* {2}$/);
    expect(lines[4]).toBe(
      '2 files use AI in a way that was [not checked](#what-i-could-not-see).'
    );
    expect(lines.indexOf('## What to build first')).toBeGreaterThan(4);
  });

  it('does not end on a plain "No gap was found." beside them', () => {
    expect(topOf([], allMet)).toContain('\nNo gap was found.');
    expect(topOf(FILES, allMet)).toContain(
      '\nNo gap was found, but 5 files use AI in a way that was [not checked](#what-i-could-not-see).'
    );
    const unseen = {
      touchpoints: [touchpoint({ class: 'mcp-tool-surface' })],
      controls: [control('CL-TYPE')],
      notes: [
        {
          touchpointId: chat.id,
          rung: 'CL-GATE',
          state: 'unknown' as const,
          evidence: ['a.test.ts'],
        },
      ],
    };
    expect(topOf(FILES.slice(0, 1), unseen)).toContain(
      'a check that could not be told. See [Could not tell](#could-not-tell). 1 file uses AI in a way that was [not checked](#what-i-could-not-see).'
    );
  });

  it('says nothing of it when there are none', () => {
    expect(topOf([])).toContain('\nNo place that uses AI was found.\n');
    expect(topOf([])).toContain('\nNo gap was found.');
    expect(topOf([], {})).not.toContain('cannot read');
  });
});
