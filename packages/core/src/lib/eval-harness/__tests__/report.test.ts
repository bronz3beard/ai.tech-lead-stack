import { buildGraph } from '../graph';
import { priorityText, renderReport } from '../report';
import { ladderV1, touchpoint } from './fixtures/inputs';

const chat = touchpoint();
const control = (rung: string) => ({
  id: `${rung}:x`,
  rung,
  file: null,
  evidence: 'e',
  attachedTo: [chat.id],
});
const graph = buildGraph({
  generatedAt: '2026-12-14T00:00:00Z',
  inventory: { mode: 'script-only', notScanned: [] },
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
});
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
  it('shows every gap with its failure mode, cheapest control and effort', () => {
    expect(gapRows).toHaveLength(2);
    for (const g of graph.gaps) {
      const line = gapRows.find((l) => l.includes(`| ${g.requirement} |`));
      expect(line).toContain(g.failureMode);
      expect(line).toContain(g.cheapestControl);
      expect(line).toContain(`| ${g.effort} |`);
    }
    expect(gapRows.find((l) => l.includes('CL-JUDGE'))).toContain(
      'Open-ended text has no single reference output'
    );
  });

  it('prints a lower-bound priority with its unknown inputs, never bare', () => {
    expect(report).not.toMatch(/\| 4 \|/);
    expect(
      gapRows.every((l) => l.includes('≥ 4 (unknown: exposure:clean-code)'))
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
    expect(report).toContain(
      'need not be the one that runs the touchpoint’s test'
    );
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
