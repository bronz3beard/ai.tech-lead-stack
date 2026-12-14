import { parseSource } from '../ast';
import { collectControls, markJudges } from '../collect-controls';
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
});

const files = {
  'src/chat.ts':
    "import { generateText } from 'ai';\nexport const go = generateText;\n",
  'src/chat.test.ts': "import { go } from './chat';\ngo;\n",
  'scripts/judge.ts': "import { go } from '../src/chat';\ngo;\n",
};
const sources = new Map(
  Object.entries(files).map(([path, text]) => [
    path,
    parseSource({ path, text }),
  ])
);
const meta = (): RepoMeta => ({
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
    { file: '.github/workflows/ci.yml', pullRequest: true, runs: ['npm test'] },
  ],
  shellTexts: new Map(),
  calibration: [],
  labels: new Map(),
  problems: [],
});
const run = (judgeModel: string | null = 'm1') =>
  collectControls({
    touchpoints: [tp('scripts/judge.ts', judgeModel), tp('src/chat.ts', 'm1')],
    sources,
    tests: ['src/chat.test.ts'],
    meta: meta(),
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
});
