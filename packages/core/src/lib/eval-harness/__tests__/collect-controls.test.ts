import { parseSource } from '../ast';
import { collectControls, markJudges } from '../collect-controls';
import { importGraph } from '../import-graph';
import type { Touchpoint } from '../inventory-schema';
import type { RepoMeta } from '../repo-meta';

const tp = (file: string, modelId: string | null): Touchpoint => ({
  id: `${file}#generateText:1`,
  file,
  line: 1,
  callee: 'generateText',
  class: 'text-generation',
  provider: { name: 'anthropic', locality: 'cloud', evidence: 'x' },
  modelId,
  usesTools: false,
  usesSchema: false,
  hasOutputCap: false,
  hasRetry: false,
  hasContextBudget: false,
  safeguardEvidence: [],
  role: 'subject',
  blast: 1,
  blastSignals: [],
});
describe('markJudges', () => {
  it('marks code touchpoints in an eval or audit entry file as judges', () => {
    const touchpoints = [tp('scripts/judge.ts', 'm1'), tp('src/chat.ts', 'm1')];
    const manifests = [
      { dir: '', scripts: { 'judge:eval': 'tsx scripts/judge.ts' } },
    ];
    expect(markJudges({ touchpoints, manifests }).map((t) => t.role)).toEqual([
      'judge',
      'subject',
    ]);
  });

  /** The role of the model address in `src/llm.ts`, which the eval imports. */
  const role = (files: Record<string, string>) => {
    const parsed = Object.entries({
      'evals/run.ts': "import { url } from '../src/llm';",
      'src/llm.ts': '',
      ...files,
    }).map(([path, text]) => parseSource({ path, text }));
    const place = { ...tp('src/llm.ts', null), callee: 'endpoint' };
    return markJudges({
      touchpoints: [place],
      manifests: [
        {
          dir: '',
          scripts: { eval: 'tsx evals/run.ts' },
          packages: ['openai', '@x/llm', 'llm-kit'],
        },
        { dir: 'packages/llm', name: '@me/llm', scripts: {} },
      ],
      graph: importGraph(parsed),
      sources: new Map(parsed.map((sf) => [sf.fileName, sf])),
    })[0].role;
  };

  it.each<[string, string, string]>([
    ['nothing', 'go();', 'judge'],
    ['a path', "import { url } from './llm';", 'subject'],
    ['a path alias', "import { url } from '@/llm';", 'subject'],
    ['a folder alias', "import { url } from 'src/llm';", 'subject'],
    ['a subpath import', "import { url } from '#llm';", 'subject'],
    ['a relative require', "const { url } = require('./llm');", 'subject'],
    ['a require by alias', "const { url } = require('~/llm');", 'subject'],
    ['its built file', "import { url } from '../dist/llm.js';", 'subject'],
    ['a package of the repo', "import { url } from '@me/llm';", 'subject'],
    ['an installed package', "import { url } from '@x/llm';", 'judge'],
    ['part of a package', "import { url } from 'llm-kit/llm';", 'judge'],
    ['another file', "import { url } from '@/other';", 'judge'],
  ])('a helper of an eval, when the app imports %s', (_label, text, wanted) => {
    expect(role({ 'src/app.ts': text })).toBe(wanted);
  });

  it('an entry file that only entry files of evals import stays a judge', () => {
    const names = ['a', 'b', 'c'];
    const roles = (graph: [string, string[]][]) =>
      markJudges({
        touchpoints: names.map((n) => tp(`${n}.ts`, null)),
        manifests: [
          {
            dir: '',
            scripts: Object.fromEntries(
              names.map((n) => [`eval:${n}`, `tsx ${n}.ts`])
            ),
          },
        ],
        graph: new Map(graph),
      }).map((t) => t.role[0]);
    const chain: [string, string[]][] = [
      ['b.ts', ['a.ts']],
      ['c.ts', ['b.ts']],
    ];
    expect(roles(chain)).toEqual(['j', 'j', 'j']);
    expect(roles([...chain, ['x.test.ts', ['c.ts']]])[2]).toBe('j');
    expect(roles([...chain, ['app.ts', ['b.ts']]])).toEqual(['s', 's', 'j']);
  });

  it('a helper of an eval, when only a test imports it by an alias', () => {
    const text = "import { url } from '@/llm';";
    expect(role({ 'src/a.test.ts': text })).toBe('judge');
  });
});

const files = {
  'src/chat.ts':
    "import { generateText } from 'ai'; export const go = generateText;\n",
  'src/chat.test.ts': "import { go } from './chat';\nit('x', go);\n",
  'scripts/judge.ts':
    "import { go } from '../src/chat';\nif (go() !== 'y') process.exit(1);\n",
};
const sources = new Map(
  Object.entries(files).map(([path, text]) => [
    path,
    parseSource({ path, text }),
  ])
);
const meta = (modelId: string): RepoMeta => ({
  manifests: [
    {
      dir: '',
      scripts: { 'judge:eval': 'tsx scripts/judge.ts', test: 'jest' },
    },
  ],
  hooks: [
    {
      file: '.ai/hooks/h.json',
      id: 'h',
      action: 'block',
      diffContains: ['src/**'],
    },
  ],
  workflows: [
    {
      file: '.github/workflows/ci.yml',
      pullRequest: true,
      runs: ['npm test'],
      steps: [{ run: 'npm test', dir: '', sure: true }],
      unread: [],
    },
  ],
  shellTexts: new Map(),
  otherCi: [],
  calibration: [
    {
      judgeFile: 'scripts/judge.ts',
      modelId,
      labelsFile: 'l.jsonl',
      measuredAt: '2026-12-01',
      guards: ['src/chat.ts'],
    },
  ],
  labels: new Map([
    [
      'l.jsonl',
      [1, 2, 3, 4, 5, 6].map((id) => ({
        id: `${id}`,
        human: id < 4,
        judge: id < 4,
      })),
    ],
  ]),
  problems: [],
});
const run = (judgeModel: string | null) =>
  collectControls({
    touchpoints: [tp('scripts/judge.ts', judgeModel), tp('src/chat.ts', 'm1')],
    sources,
    tests: ['src/chat.test.ts'],
    meta: meta('m1'),
  });

describe('collectControls', () => {
  it('joins tests, evals and types', () => {
    const { controls } = run('m1');
    const chat = 'src/chat.ts#generateText:1';
    expect(
      controls
        .filter((c) => c.attachedTo.includes(chat))
        .filter((c) => ['CL-TEST', 'CL-EVAL', 'CL-TYPE'].includes(c.rung))
        .map((c) => c.id)
    ).toEqual(['CL-EVAL:package.json:judge:eval', 'CL-TEST:src/chat.test.ts']);
  });

  it('joins hooks and pull_request workflows', () => {
    const { controls } = run('m1');
    const chat = 'src/chat.ts#generateText:1';
    expect(
      controls
        .filter((c) => c.attachedTo.includes(chat))
        .filter((c) => ['CL-GATE', 'CL-HUMAN'].includes(c.rung))
        .map((c) => c.id)
    ).toEqual(['CL-GATE:.ai/hooks/h.json', 'CL-GATE:.github/workflows/ci.yml']);
  });

  it('gives a calibrated judge its control', () => {
    const { controls } = run('m1');
    const chat = 'src/chat.ts#generateText:1';
    expect(
      controls
        .filter((c) => c.attachedTo.includes(chat))
        .filter((c) => ['CL-JUDGE'].includes(c.rung))
        .map((c) => c.id)
    ).toEqual([`CL-JUDGE:scripts/judge.ts#generateText:1:${chat}`]);
  });

  it('gives no judge control when the model is not pinned in code', () => {
    const { controls, checks } = run(null);
    expect(controls.some((c) => c.rung === 'CL-JUDGE')).toBe(false);
    expect(checks).toEqual([
      {
        id: 'P15',
        subject: 'scripts/judge.ts#generateText:1',
        computed: false,
        detail: 'model id not pinned in code',
      },
    ]);
  });

  it('computes P15 from the labels and flags a same-model judge', () => {
    const { checks } = run('m1');
    const chat = 'src/chat.ts#generateText:1';
    expect(checks).toEqual([
      {
        id: 'P15',
        subject: 'scripts/judge.ts#generateText:1',
        computed: true,
        detail:
          'm1: TPR 1.00, TNR 1.00 (3 positive, 3 negative): it refuses 0% of the good answers (false rejects) and lets 0% of the bad ones pass (false accepts)',
      },
      {
        id: 'P21',
        subject: `scripts/judge.ts#generateText:1 → ${chat}`,
        computed: true,
        detail: 'same-model judge (m1)',
      },
    ]);
  });

  it('says in P15 why a judge that always says yes proves nothing', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((id) => ({
      id: `${id}`,
      human: id < 4,
      judge: true,
    }));
    const { controls, checks } = collectControls({
      touchpoints: [tp('scripts/judge.ts', 'm1'), tp('src/chat.ts', 'm2')],
      sources,
      tests: [],
      meta: { ...meta('m1'), labels: new Map([['l.jsonl', rows]]) },
    });
    expect(controls.some((c) => c.rung === 'CL-JUDGE')).toBe(false);
    expect(checks).toEqual([
      {
        id: 'P15',
        subject: 'scripts/judge.ts#generateText:1',
        computed: true,
        detail:
          'm1: TPR 1.00, TNR 0.00 (3 positive, 3 negative): it refuses 0% of the good answers (false rejects) and lets 100% of the bad ones pass (false accepts). That proves nothing: TPR and TNR together are not more than 1, and a judge that always says yes gets 1',
      },
    ]);
  });

  it('does not compute P15 from labels without both classes', () => {
    const labels = new Map([
      ['l.jsonl', [{ id: '1', human: true, judge: true }]],
    ]);
    const { checks } = collectControls({
      touchpoints: [tp('scripts/judge.ts', 'm1'), tp('src/other.ts', 'm2')],
      sources,
      tests: [],
      meta: { ...meta('m1'), labels },
    });
    expect(checks).toEqual([
      {
        id: 'P15',
        subject: 'scripts/judge.ts#generateText:1',
        computed: false,
        detail:
          'm1: labels need 3 different answers that a person marked good and 3 marked bad; still missing: 2 good and 3 bad',
      },
    ]);
  });

  it.each([
    ['m1', ['P21 same-model judge (m1)']],
    ['m2', []],
  ])(
    'compares the measured model %s of a judge that takes its model at run time',
    (modelId, flagged) => {
      const [record] = meta(modelId).calibration;
      const { checks } = collectControls({
        touchpoints: [tp('scripts/judge.ts', null), tp('src/chat.ts', 'm1')],
        sources,
        tests: [],
        meta: {
          ...meta(modelId),
          calibration: [{ ...record, chosenAtRun: true }],
        },
      });
      expect(
        checks.filter((c) => c.id === 'P21').map((c) => `${c.id} ${c.detail}`)
      ).toEqual(flagged);
    }
  );

  it('flags a same-model judge (P21) without a calibration record', () => {
    const { checks } = collectControls({
      touchpoints: [tp('scripts/judge.ts', 'm1'), tp('src/chat.ts', 'm1')],
      sources,
      tests: [],
      meta: { ...meta('m1'), calibration: [] },
    });
    expect(checks.map((c) => `${c.id} ${c.detail}`)).toEqual([
      'P15 uncalibrated for m1 (records exist for: none)',
      'P21 same-model judge (m1)',
    ]);
  });
});

describe('a file that still says that it is not written', () => {
  const TEST = 'src/chat.test.ts';
  const JUDGE = 'scripts/judge.ts';
  const ALL = 'scripts/all.ts';
  const OPEN = "throw new Error('Not written yet');\n";
  /** The checks of the chat with these words added to `file`. One eval script runs
   * the judge, and one a file that only imports it. */
  const rungs = (file?: string) => {
    const texts = { ...files, [ALL]: "import './judge';\n" };
    const parsed = Object.entries(texts).map(([path, text]) =>
      parseSource({ path, text: path === file ? text + OPEN : text })
    );
    const scripts = {
      'judge:eval': `tsx ${JUDGE}`,
      'all:eval': `tsx ${ALL}`,
      test: 'jest',
    };
    const { controls } = collectControls({
      touchpoints: [tp(JUDGE, 'm1'), tp('src/chat.ts', 'm1')],
      sources: new Map(parsed.map((sf) => [sf.fileName, sf])),
      tests: [TEST],
      meta: { ...meta('m1'), hooks: [], manifests: [{ dir: '', scripts }] },
    });
    const own = controls.filter((c) =>
      c.attachedTo.includes('src/chat.ts#generateText:1')
    );
    return [...new Set(own.map((c) => c.rung))].join(' ');
  };

  it.each<[string | undefined, string]>([
    [undefined, 'CL-EVAL CL-GATE CL-JUDGE CL-TEST'],
    [TEST, 'CL-EVAL CL-JUDGE'],
    [JUDGE, 'CL-GATE CL-TEST'],
    // The model call itself may have a part of a recipe that is not written.
    ['src/chat.ts', 'CL-EVAL CL-GATE CL-JUDGE CL-TEST'],
  ])('proves nothing: %s', (file, expected) => {
    expect(rungs(file)).toBe(expected);
  });
});

describe('a CI that is not read', () => {
  const chat = 'src/chat.ts#generateText:1';
  const prompt = {
    ...tp('.ai/skills/a.md', null),
    id: 'a',
    class: 'prompt' as const,
  };
  const python = { ...tp('svc/a.py', null), id: 'py' };
  const gates = (over: Partial<RepoMeta>) =>
    collectControls({
      touchpoints: [tp('src/chat.ts', 'm1'), prompt, python],
      sources,
      tests: [],
      meta: { ...meta('m1'), ...over },
    })
      .notes.filter((n) => n.rung === 'CL-GATE')
      .map((n) => `${n.touchpointId} ${n.state} ${n.evidence.join()}`);
  const wf = { file: '.github/workflows/ci.yml' };

  it.each<[string, Partial<RepoMeta>, string]>([
    ['another CI', { otherCi: ['.gitlab-ci.yml'] }, '.gitlab-ci.yml'],
    [
      'a workflow that does not parse',
      { workflows: [{ ...wf, error: 'x' }] },
      wf.file,
    ],
    [
      'a step that is not read',
      {
        workflows: [
          { ...wf, pullRequest: true, runs: [], steps: [], unread: ['a/b@v1'] },
        ],
      },
      wf.file,
    ],
  ])(
    '%s: every parsed file and prompt, with the file',
    (_label, over, file) => {
      expect(gates(over)).toEqual([
        `${chat} unknown ${file}`,
        `a unknown ${file}`,
      ]);
    }
  );

  it('gives no note when every workflow is read', () => {
    expect(gates({})).toEqual([]);
  });
});

describe('a limit set by the caller', () => {
  const budgetNotes = (file: string, text: string) => {
    const files = [
      ['src/chat.ts', ''],
      [file, text],
      ['src/far.ts', "import './caller';\ntruncate(x);\n"],
      ['scripts/judge.ts', ''],
    ];
    return collectControls({
      touchpoints: [tp('src/chat.ts', null)],
      sources: new Map(
        files.map(([path, text]) => [path, parseSource({ path, text })])
      ),
      tests: [],
      meta: { ...meta('m1'), calibration: [] },
    }).notes.map((n) => `${n.rung} ${n.state} ${n.evidence.join()}`);
  };
  const LIMITS = "import { go } from './chat';\ngo(truncate(x));\n";

  it('is unknown when a file that imports the call limits something', () => {
    expect(budgetNotes('src/caller.ts', LIMITS)).toEqual([
      'LR7-context-budget unknown src/caller.ts',
    ]);
  });

  it.each([
    ['the importer limits nothing', 'src/caller.ts', "import './chat';\n"],
    ['the importer is a test', 'src/chat.test.ts', LIMITS],
  ])('gives no note when %s', (_label, file, text) => {
    expect(budgetNotes(file, text)).toEqual([]);
  });
});
