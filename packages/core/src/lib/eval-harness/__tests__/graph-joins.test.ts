import { couldNotSee, DETECTOR_GAPS, unknownInputs } from '../graph-joins';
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

describe('couldNotSee', () => {
  it('lists sources not used, languages, problems, then the detector gaps', () => {
    expect(
      couldNotSee({
        sources: [
          source('clean-code', 'not-run'),
          source('product-strategist', 'invalid'),
          source('retro-ledger', 'not-enabled'),
        ],
        notScanned: [{ extension: '.py', count: 2 }],
        problems: ['x.json: not parsed'],
      })
    ).toEqual([
      'clean-code: not run (run: /tls:clean-code)',
      'product-strategist: invalid, not used (first)',
      'retro-ledger: not enabled (.dev-team/retro/entries absent); recurrence counted as 0',
      'languages not scanned: .py (2 files)',
      'x.json: not parsed',
      ...DETECTOR_GAPS,
    ]);
    expect(
      couldNotSee({
        sources: [source('retro-ledger', 'partial')],
        notScanned: [],
        problems: [],
      })[0]
    ).toBe('retro-ledger: 2 entries invalid; recurrence is a lower bound');
  });
});
