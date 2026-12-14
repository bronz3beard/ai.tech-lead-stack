import {
  MAX_EVIDENCE_CHARS,
  auditFindingSchema,
} from '../audit-finding-schema';

const finding = {
  id: 'sec-1',
  source: 'security-audit',
  file: 'src/app/api/route.ts',
  line: 12,
  category: 'injection',
  severity: 'high',
  kind: 'mechanical',
  evidence: 'Raw SQL built from the request body.',
};
const okFinding = (value: object) =>
  auditFindingSchema.safeParse(value).success;

describe('auditFindingSchema', () => {
  it('accepts a finding; rejects an unknown key or a missing file', () => {
    expect(okFinding(finding)).toBe(true);
    expect(okFinding({ ...finding, extra: 1 })).toBe(false);
    const noFile: Partial<typeof finding> = { ...finding };
    delete noFile.file;
    expect(okFinding(noFile)).toBe(false);
  });

  it.each(['/etc/passwd', '~/x.ts', '../x.ts', 'a/../b.ts', 'a\\b.ts', 'C:/x'])(
    'rejects the path %s',
    (path) => {
      expect(okFinding({ ...finding, file: path })).toBe(false);
    }
  );

  it('caps evidence; rejects an unknown severity or kind', () => {
    const long = 'x'.repeat(MAX_EVIDENCE_CHARS + 1);
    expect(okFinding({ ...finding, evidence: long })).toBe(false);
    expect(okFinding({ ...finding, severity: 'blocker' })).toBe(false);
    expect(okFinding({ ...finding, kind: 'guess' })).toBe(false);
  });
});
