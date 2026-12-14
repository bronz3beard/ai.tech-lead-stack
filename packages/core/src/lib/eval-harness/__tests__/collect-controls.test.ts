import { markJudges } from '../collect-controls';
import type { Touchpoint } from '../inventory-schema';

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
