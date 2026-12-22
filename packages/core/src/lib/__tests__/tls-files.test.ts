import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeTlsFile } from '../tls-files';

describe('writeTlsFile', () => {
  it('refuses a path that leaves .tls, and writes nothing', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tls-files-'));
    await expect(
      writeTlsFile({ root, file: '../outside.txt', data: 'x' })
    ).rejects.toThrow('../outside.txt is not a path inside .tls');
    await expect(
      writeTlsFile({ root, file: '/etc/outside.txt', data: 'x' })
    ).rejects.toThrow('/etc/outside.txt is not a path inside .tls');
    expect(existsSync(path.join(root, 'outside.txt'))).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });
});
