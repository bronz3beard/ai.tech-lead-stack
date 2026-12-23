import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { refusedPath, skillSourceRefusal } from '../skill-source-paths';
import { guardLines } from '../skill-guard';
import fixture from './fixtures/skill-source-paths.json';

const places: Record<string, string> = {
  '<install>': '/opt/toolbox',
  '<project>': '/work/app',
  '<home>': '/home/someone',
};
const real = (p: string) =>
  p.replace(/^<\w+>/, (token) => places[token]).replace(/\//g, path.sep);

describe('skill source paths', () => {
  it.each(fixture.cases)('$path refused: $refused', ({ path: p, refused }) => {
    const install = real('<install>');
    expect(refusedPath(real(p), install) !== null).toBe(refused);
  });

  it('refuses a file with a guard head, but not inside a toolbox repo', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tls-paths-'));
    const file = path.join(dir, 'copy.md');
    const text = `---\n${guardLines('ask').join('\n')}\nname: ask\n---\n`;
    await fs.writeFile(file, text);
    await fs.writeFile(path.join(dir, 'plain.md'), '# notes\n');
    const input = { file, project: dir, install: null };
    expect(await skillSourceRefusal(input)).toMatch(/tls-guard/);
    expect(
      await skillSourceRefusal({ ...input, file: path.join(dir, 'plain.md') })
    ).toBeNull();
    const pkg = JSON.stringify({ name: 'tech-lead-stack-workspace' });
    await fs.writeFile(path.join(dir, 'package.json'), pkg);
    // The name alone can be planted: a toolbox repo also has these folders.
    expect(await skillSourceRefusal(input)).toMatch(/tls-guard/);
    await fs.mkdir(path.join(dir, '.ai/skills'), { recursive: true });
    await fs.mkdir(path.join(dir, '.agents/workflows'), { recursive: true });
    expect(await skillSourceRefusal(input)).toBeNull();
    await fs.rm(dir, { recursive: true, force: true });
  });
});
