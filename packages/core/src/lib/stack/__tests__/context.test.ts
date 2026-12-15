import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { stackContext, stackContextFrom } from '../context';

describe('stackContext', () => {
  let root: string;
  const put = async (file: string, text = '') => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), text);
  };
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'stack-context-'));
    await put('package.json', 'x'.repeat(50));
    await put('src/a.ts');
    await put('svc/go.mod', 'module svc');
    await put('svc/main.go');
    await put('svc/util.go');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('starts with the stack line, then the capped root-level manifests', async () => {
    expect(await stackContext(root, 10)).toBe(
      [
        'stack: Go 2 files (not scanned), TypeScript/JavaScript 1 file (scanned)',
        '### package.json\n```\nxxxxxxxxxx\n```',
      ].join('\n\n')
    );
  });

  it('keeps at most eight manifest files', async () => {
    for (const n of 'abcdefghi') await put(`${n}.csproj`, n);
    const chunks = (await stackContext(root)).split('\n\n');
    expect(chunks.filter((c) => c.startsWith('### '))).toHaveLength(8);
  });

  it('builds the same context from any file list and reader (GitHub)', async () => {
    const files = ['node_modules/x/a.py', 'go.mod', 'main.go', 'package.json'];
    const read = async (f: string) => (f === 'go.mod' ? 'module m' : null);
    expect(await stackContextFrom(files, read)).toBe(
      'stack: Go 1 file (not scanned), TypeScript/JavaScript 0 files (scanned)' +
        '\n\n### go.mod\n```\nmodule m\n```'
    );
  });
});
