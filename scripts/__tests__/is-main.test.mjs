import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HELPER = pathToFileURL(path.join(SCRIPTS, 'lib', 'is-main.mjs')).href;
// os.tmpdir() is itself behind a symlink on macOS (/var -> /private/var).
const DIR = await mkdtemp(path.join(os.tmpdir(), 'is-main-'));
after(() => rm(DIR, { recursive: true, force: true }));
const real = path.join(DIR, 'real');
await mkdir(real);
await writeFile(path.join(real, 'probe.mjs'),
  `import { isMain } from '${HELPER}';\nconsole.log(isMain(import.meta.url));\n`);
await writeFile(path.join(real, 'importer.mjs'), `import './probe.mjs';\n`);
await symlink(path.join(real, 'probe.mjs'), path.join(real, 'probe-link.mjs'));
await symlink(real, path.join(DIR, 'linked'), 'dir');
await symlink(real, path.join(DIR, 'with space'), 'dir');
const run = (file) => execFileSync(process.execPath, [file], { encoding: 'utf8' }).trim();

describe('isMain', () => {
  it('is true when started by path', () => assert.strictEqual(run(path.join(real, 'probe.mjs')), 'true'));
  it('is true through a file symlink', () => assert.strictEqual(run(path.join(real, 'probe-link.mjs')), 'true'));
  it('is true through a symlinked folder', () => assert.strictEqual(run(path.join(DIR, 'linked', 'probe.mjs')), 'true'));
  it('is true in a folder with a space in its name', () => assert.strictEqual(run(path.join(DIR, 'with space', 'probe.mjs')), 'true'));
  it('is false when another script imports it', () => assert.strictEqual(run(path.join(real, 'importer.mjs')), 'false'));
});

describe('scripts use isMain for their main guard', () => {
  it('no script compares process.argv[1] by hand', async () => {
    const files = (await readdir(SCRIPTS, { recursive: true }))
      .filter((f) => f.endsWith('.mjs') && !f.includes('__tests__') && f !== path.join('lib', 'is-main.mjs'));
    const offenders = [];
    for (const f of files) if ((await readFile(path.join(SCRIPTS, f), 'utf8')).includes('process.argv[1]')) offenders.push(f);
    assert.deepStrictEqual(offenders, [], 'use isMain(import.meta.url) from scripts/lib/is-main.mjs');
  });
});
