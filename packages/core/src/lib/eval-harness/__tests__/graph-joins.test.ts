import type { AuditFinding } from '../../findings/audit-finding-schema';
import {
  couldNotSee,
  DETECTOR_GAPS,
  joinByFile,
  unknownInputs,
} from '../graph-joins';
import type { SourceStatus } from '../sources';
import { discoverStack } from '../../stack/stack';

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
        stack: discoverStack(
          'a/requirements.txt b/pyproject.toml a/x.py b/y.py go.mod z.ts'.split(
            ' '
          )
        ),
        touchpoints: [
          { unknown: ['control:CL-TYPE', 'blast'] },
          { unknown: [] },
        ],
        problems: ['x.json: not parsed'],
      })
    ).toEqual([
      'clean-code: not run (run: /tls:clean-code)',
      'product-strategist: invalid, not used (first)',
      'retro-ledger: not enabled (.dev-team/retro/entries absent); recurrence counted as 0',
      'controls unknown, not absent, for 1 touchpoint (marked ? in the matrix): what is unknown has no ranked gap',
      'languages not parsed: Python, 2 files, SDK rules (manifests: a/requirements.txt, b/pyproject.toml)',
      'x.json: not parsed',
      ...DETECTOR_GAPS,
    ]);
    expect(
      couldNotSee({
        sources: [source('retro-ledger', 'partial')],
        stack: [],
        touchpoints: [],
        problems: [],
      })[0]
    ).toBe('retro-ledger: 2 entries invalid; recurrence is a lower bound');
  });
});

describe('joinByFile', () => {
  const finding = (id: string, file: string): AuditFinding => ({
    id,
    source: 'security-audit',
    file,
    category: 'injection',
    severity: 'high',
    kind: 'judgement',
    evidence: 'not copied',
  });
  const touchpoints = [
    { id: 'src/a.ts#x:1', file: 'src/a.ts' },
    { id: 'src/a.ts#x:2', file: 'src/a.ts' },
  ];

  it('joins findings and retro entries by file, without evidence text', () => {
    const joined = joinByFile({
      findings: [finding('f2', 'src/a.ts'), finding('f1', 'src/other.ts')],
      retroEntries: [
        {
          id: 'RL-1',
          file: 'RL-1.json',
          status: null,
          joinPaths: ['src/a.ts'],
        },
      ],
      touchpoints,
    });
    expect(joined.findings.map((f) => f.id)).toEqual([
      'security-audit:f1',
      'security-audit:f2',
    ]);
    expect(JSON.stringify(joined)).not.toContain('not copied');
    expect(joined.edges).toEqual([
      { from: 'security-audit:f2', to: 'src/a.ts#x:1', kind: 'finding' },
      { from: 'security-audit:f2', to: 'src/a.ts#x:2', kind: 'finding' },
      { from: 'RL-1', to: 'src/a.ts#x:1', kind: 'retro-entry' },
      { from: 'RL-1', to: 'src/a.ts#x:2', kind: 'retro-entry' },
    ]);
  });
});
