/**
 * Makes `<root>/.tls/` with `.tls/.gitignore`, holding `*`, when it is
 * missing, so git ignores what the toolbox keeps in a project. An existing
 * ignore file is kept as it is; the project's own `.gitignore` is never
 * touched. Async only: the MCP server calls it.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function ensureTlsIgnore(root: string): Promise<void> {
  await mkdir(path.join(root, '.tls'), { recursive: true });
  try {
    await writeFile(path.join(root, '.tls', '.gitignore'), '*\n', {
      flag: 'wx',
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}
