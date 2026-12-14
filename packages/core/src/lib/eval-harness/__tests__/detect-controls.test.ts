import { parseSource } from '../ast';
import { evalControls, judgeFiles, testControls } from '../detect-controls';
import { importGraph } from '../import-graph';
import type { TouchpointClass } from '../inventory-schema';
import type { Manifest } from '../package-scripts';

const graph = importGraph(
  [
    ['src/__tests__/chat.test.ts', "import { x } from '../mid';"],
    ['src/mid.ts', "import { chat } from './chat.js';"],
    ['src/chat.ts', ''],
    ['src/other.ts', ''],
    ['scripts/eval.ts', "import '../src/mid';"],
    ['scripts/judge.ts', ''],
    ['scripts/unrelated.test.ts', ''],
  ].map(([path, text]) => parseSource({ path, text }))
);
const tp = (file: string, cls: TouchpointClass = 'text-generation') => ({
  id: `${file}#generateText:1`,
  file,
  class: cls,
});
const touchpoints = [
  tp('src/chat.ts'),
  tp('src/other.ts'),
  tp('scripts/judge.ts', 'structured-output'),
];
const manifests: Manifest[] = [
  {
    dir: '',
    scripts: {
      'reflexion:eval': 'pnpm --filter core run reflexion:eval',
      eval: 'tsx scripts/eval.ts',
      'judge:audit': 'tsx scripts/judge.ts',
      evaluate: 'tsx scripts/other.ts',
    },
  },
];

describe('testControls', () => {
  it('attaches a test to every touchpoint whose file it reaches, two hops away', () => {
    expect(
      testControls({
        touchpoints,
        graph,
        tests: ['scripts/unrelated.test.ts', 'src/__tests__/chat.test.ts'],
      })
    ).toEqual([
      {
        id: 'CL-TEST:src/__tests__/chat.test.ts',
        rung: 'CL-TEST',
        file: 'src/__tests__/chat.test.ts',
        evidence: 'imports src/chat.ts',
        attachedTo: ['src/chat.ts#generateText:1'],
      },
    ]);
  });
});

describe('evalControls', () => {
  it('attaches an eval script whose entry reaches the touchpoint file', () => {
    expect(evalControls({ touchpoints, graph, manifests })).toEqual([
      {
        id: 'CL-EVAL:package.json:eval',
        rung: 'CL-EVAL',
        file: 'package.json',
        evidence: '"eval" runs scripts/eval.ts',
        attachedTo: ['src/chat.ts#generateText:1'],
      },
    ]);
  });

  it('gives no CL-EVAL to a touchpoint inside the eval entry itself', () => {
    const own = [tp('scripts/eval.ts')];
    expect(
      evalControls({ touchpoints: own, graph, manifests })[0].attachedTo
    ).toEqual([]);
  });
});

describe('judgeFiles', () => {
  it('lists the entry files of eval and audit scripts, sorted', () => {
    expect(judgeFiles({ manifests })).toEqual([
      'scripts/eval.ts',
      'scripts/judge.ts',
    ]);
  });
});
