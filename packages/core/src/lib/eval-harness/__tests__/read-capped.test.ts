import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readCapped } from '../read-capped';

describe('readCapped', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'eh-cap-'));
    await writeFile(path.join(root, 'a.py'), 'aaaa');
    await writeFile(path.join(root, 'b.py'), 'b'.repeat(20));
    await writeFile(path.join(root, 'c.py'), 'c\0c');
    await writeFile(path.join(root, 'd.py'), 'dddddd');
  });
  afterAll(() => rm(root, { recursive: true, force: true }));

  it('names every file it leaves out and why', async () => {
    const files = ['a.py', 'b.py', 'c.py', 'd.py', 'gone.py'];
    expect(
      await readCapped({ root, files, maxFileBytes: 10, maxTotalBytes: 8 })
    ).toEqual({
      texts: [{ file: 'a.py', text: 'aaaa' }],
      skipped: [
        'b.py: not read (over 10 bytes)',
        'c.py: not read (binary)',
        'd.py: not read (run cap of 8 bytes)',
        'gone.py: not read (ENOENT)',
      ],
    });
  });

  it('drops the byte order mark that some editors put first', async () => {
    const mark = String.fromCharCode(0xfeff);
    await writeFile(path.join(root, 'Ask.cs'), `${mark}using OpenAI;`);
    expect(await readCapped({ root, files: ['Ask.cs'] })).toEqual({
      texts: [{ file: 'Ask.cs', text: 'using OpenAI;' }],
      skipped: [],
    });
  });
});
