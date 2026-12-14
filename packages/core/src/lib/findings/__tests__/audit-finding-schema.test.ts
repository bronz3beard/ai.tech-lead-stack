import {
  MAX_EVIDENCE_CHARS,
  MAX_FINDINGS,
  auditFindingSchema,
  findingsFileSchema,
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

const file = (findings: object[] = [finding], extra: object = {}) => ({
  schemaVersion: 1,
  source: 'security-audit',
  generatedAt: '2026-12-13T10:00:00Z',
  findings,
  ...extra,
});
const ok = (value: object) => findingsFileSchema.safeParse(value).success;

describe('findingsFileSchema', () => {
  it('accepts a valid file, and an empty one ("ran, found nothing")', () => {
    expect(ok(file())).toBe(true);
    expect(ok(file([]))).toBe(true);
  });

  it('rejects an unknown key, an invalid finding or schema version 2', () => {
    expect(ok(file([finding], { extra: 1 }))).toBe(false);
    expect(ok(file([{ ...finding, extra: 1 }]))).toBe(false);
    expect(ok(file([finding], { schemaVersion: 2 }))).toBe(false);
  });

  it("rejects a duplicate id, and a finding whose source is not the file's", () => {
    expect(ok(file([finding, { ...finding }]))).toBe(false);
    expect(ok(file([{ ...finding, source: 'clean-code' }]))).toBe(false);
  });

  it(`caps the file at ${MAX_FINDINGS} findings`, () => {
    const many = Array.from({ length: MAX_FINDINGS + 1 }, (_, i) => ({
      ...finding,
      id: `sec-${i}`,
    }));
    expect(ok(file(many))).toBe(false);
    expect(ok(file(many.slice(0, MAX_FINDINGS)))).toBe(true);
  });
});
