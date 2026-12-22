import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  latestDated,
  readAiImpact,
  readFindingsSources,
  readIfPresent,
} from '../sources';

const finding = (source: string, id: string) => ({
  id,
  source,
  file: 'src/chat.ts',
  category: 'injection',
  severity: 'high',
  kind: 'judgement',
  evidence: 'prompt built from user text',
});
const file = (source: string, findings: object[]) =>
  JSON.stringify({
    schemaVersion: 1,
    source,
    generatedAt: '2026-12-14T10:00:00Z',
    findings,
  });

describe('readFindingsSources', () => {
  let root: string;
  const put = async (rel: string, text: string) => {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), text);
  };
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-src-'));
    const out = '.tls/output';
    await put(
      `${out}/security-audit/2026-12-01/findings.json`,
      file('security-audit', [finding('security-audit', 'old')])
    );
    await put(
      `${out}/security-audit/2026-12-13/findings.json`,
      file('security-audit', [finding('security-audit', 'new')])
    );
    await put(`${out}/security-audit/notes/findings.json`, '{');
    await put(
      `${out}/clean-code/2026-12-13/findings.json`,
      '{"schemaVersion": 2}'
    );
    await put(
      `${out}/product-strategist/2026-12-13/findings.json`,
      file('clean-code', [])
    );
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('reads the latest date folder, and reports invalid and missing producers', async () => {
    const { sources, findings } = await readFindingsSources(root);
    expect(findings.map((f) => f.id)).toEqual(['new']);
    expect(sources.map((s) => [s.id, s.status, s.file, s.command])).toEqual([
      [
        'security-audit',
        'ok',
        '.tls/output/security-audit/2026-12-13/findings.json',
        null,
      ],
      ['technical-debt-auditor', 'not-run', null, '/tls:audit-tech-debt'],
      [
        'clean-code',
        'invalid',
        '.tls/output/clean-code/2026-12-13/findings.json',
        null,
      ],
      [
        'product-strategist',
        'invalid',
        '.tls/output/product-strategist/2026-12-13/findings.json',
        null,
      ],
    ]);
    expect(sources[2].errors.join('\n')).toMatch(/schemaVersion/);
    expect(sources[3].errors).toEqual([
      'source clean-code is not product-strategist',
    ]);
  });
});

describe('latestDated', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-dated-'));
    for (const d of ['2026-12-01', '2026-12-13', '2026-99-99', 'notes'])
      await mkdir(path.join(root, 'out', d), { recursive: true });
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('picks the latest real-date folder and ignores other names', async () => {
    expect(await latestDated({ root, dir: 'out', name: 'f.json' })).toBe(
      'out/2026-12-13/f.json'
    );
  });

  it('gives null for a missing folder, and readIfPresent null for a missing file', async () => {
    expect(await latestDated({ root, dir: 'none', name: 'f.json' })).toBeNull();
    expect(await readIfPresent(root, 'out/2026-12-13/f.json')).toBeNull();
  });
});

describe('readAiImpact', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-impact-'));
  });
  afterAll(() => rm(root, { recursive: true, force: true }));
  const report = '.tls/output/ai-impact-baseline/2026-12-13/report.json';

  it('is not-run, with the runner command, when there is no report', async () => {
    expect(await readAiImpact(root)).toEqual({
      source: {
        id: 'ai-impact-baseline',
        status: 'not-run',
        file: null,
        command: './.ai/rtk-run run ai-impact-baseline',
        errors: [],
      },
      summary: null,
    });
  });

  it('names the node command in the stack repo itself', async () => {
    const stack = await mkdtemp(path.join(os.tmpdir(), 'eh-stack-'));
    await mkdir(path.join(stack, 'scripts'));
    await writeFile(path.join(stack, 'scripts/ai-impact-baseline.mjs'), '');
    const { source } = await readAiImpact(stack);
    await rm(stack, { recursive: true, force: true });
    expect(source.command).toBe('node scripts/ai-impact-baseline.mjs');
  });

  it('reads only generatedAt, sufficient and the git delta names', async () => {
    await mkdir(path.join(root, path.dirname(report)), { recursive: true });
    const deltas = {
      git: { commitsPerWeek: { before: 1, after: 2 } },
      github: {},
    };
    await writeFile(
      path.join(root, report),
      JSON.stringify({
        generatedAt: '2026-12-13T00:00:00Z',
        sufficient: false,
        deltas,
        repo: { dir: '/x' },
      })
    );
    expect(await readAiImpact(root)).toMatchObject({
      source: { status: 'ok', file: report },
      summary: {
        generatedAt: '2026-12-13T00:00:00Z',
        sufficient: false,
        gitDeltas: ['commitsPerWeek'],
      },
    });
  });

  it('is invalid when the narrow fields do not parse', async () => {
    await writeFile(path.join(root, report), '{"sufficient": "yes"}');
    expect((await readAiImpact(root)).source.status).toBe('invalid');
  });
});
