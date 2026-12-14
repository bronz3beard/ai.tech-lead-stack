import { parseSource } from '../ast';
import { testControls } from '../detect-controls';
import { importGraph } from '../import-graph';
import type { TouchpointClass } from '../inventory-schema';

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
