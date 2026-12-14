import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { latestDated, readFindingsSources, readIfPresent } from '../sources';

describe('readFindingsSources', () => {
  let root: string;
  const put = async (rel: string, text: string) => {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), text);
  };
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-src-'));
    const out = '.ai/output';
    const ok = {
      schemaVersion: 1,
      source: 'security-audit',
      generatedAt: '2026-12-14T10:00:00Z',
      findings: [],
    };
    await put(
      `${out}/security-audit/2026-12-13/findings.json`,
      JSON.stringify(ok)
    );
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads the latest date folder, and reports missing producers', async () => {
    const { sources, findings } = await readFindingsSources(root);
    expect(findings).toEqual([]);
    expect(sources.map((s) => [s.id, s.status, s.file, s.command])).toEqual([
      [
        'security-audit',
        'ok',
        '.ai/output/security-audit/2026-12-13/findings.json',
        null,
      ],
      ['technical-debt-auditor', 'not-run', null, '/tls:audit-tech-debt'],
      ['clean-code', 'not-run', null, '/tls:clean-code-audit'],
      [
        'product-strategist',
        'not-run',
        null,
        '/tls:strategy-target-evaluation',
      ],
    ]);
  });
});

describe('latestDated', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-dated-'));
    for (const d of ['2026-12-01', '2026-12-13', 'notes'])
      await mkdir(path.join(root, 'out', d), { recursive: true });
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('picks the latest YYYY-MM-DD folder and ignores other names', async () => {
    expect(await latestDated({ root, dir: 'out', name: 'f.json' })).toBe(
      'out/2026-12-13/f.json'
    );
  });

  it('gives null for a missing folder, and readIfPresent null for a missing file', async () => {
    expect(await latestDated({ root, dir: 'none', name: 'f.json' })).toBeNull();
    expect(await readIfPresent(root, 'out/2026-12-13/f.json')).toBeNull();
  });
});
