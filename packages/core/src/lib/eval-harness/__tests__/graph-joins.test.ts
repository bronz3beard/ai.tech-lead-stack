import { unknownInputs } from '../graph-joins';
import type { SourceStatus } from '../sources';

const source = (id: string, status: SourceStatus['status']): SourceStatus => ({
  id,
  status,
  file: null,
  command: status === 'not-run' ? `/tls:${id}` : null,
  errors: status === 'ok' || status === 'not-run' ? [] : ['first', 'second'],
});

describe('unknownInputs', () => {
  it('names findings sources not used and a partial ledger', () => {
    expect(
      unknownInputs([
        source('security-audit', 'ok'),
        source('clean-code', 'not-run'),
        source('product-strategist', 'invalid'),
        source('ai-impact-baseline', 'not-run'),
        source('retro-ledger', 'partial'),
      ])
    ).toEqual([
      'exposure:clean-code',
      'exposure:product-strategist',
      'recurrence:retro',
    ]);
    expect(unknownInputs([source('retro-ledger', 'not-enabled')])).toEqual([]);
  });
});
