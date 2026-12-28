import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FOLDER = path.join(__dirname, '..');
const TSX = require.resolve('tsx/cli');
const dir = mkdtempSync(path.join(os.tmpdir(), 'aristotle-start-'));
const linkedFolder = path.join(dir, 'linked');
const linkedFile = path.join(dir, 'other-name.ts');
const importer = path.join(dir, 'importer.mts');

beforeAll(() => {
  symlinkSync(FOLDER, linkedFolder, 'dir');
  symlinkSync(path.join(FOLDER, 'eval.ts'), linkedFile);
  const target = JSON.stringify(path.join(FOLDER, 'eval.ts'));
  writeFileSync(
    importer,
    `const { runCase } = await import(${target});\nconsole.log(typeof runCase);\n`
  );
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** An unknown case ends the run before a model is chosen, so none is called. */
const start = (file: string) =>
  spawnSync(process.execPath, [TSX, file, '--case', 'nope'], {
    encoding: 'utf8',
  });

it.each([
  ['the file', path.join(FOLDER, 'eval.ts')],
  ['no extension', path.join(FOLDER, 'eval')],
  ['the compiled name', path.join(FOLDER, 'eval.js')],
  ['a linked file', linkedFile],
  ['a linked folder', path.join(linkedFolder, 'eval.ts')],
  ['a linked folder, no extension', path.join(linkedFolder, 'eval')],
])(
  'runs when started by %s',
  (_name, file) => {
    const { status, stderr } = start(file);
    expect(stderr).toContain('No eval case with id "nope".');
    expect(status).toBe(1);
  },
  60_000
);

it('stops at an empty case name, which would run and pay for every case', () => {
  // An empty key counts as none, and wins over the one in a .env file.
  const keys = {
    ANTHROPIC_API_KEY: '',
    GEMINI_API_KEY: '',
    GOOGLE_GENERATIVE_AI_API_KEY: '',
    OPENAI_API_KEY: '',
  };
  const { status, stderr } = spawnSync(
    process.execPath,
    [TSX, path.join(FOLDER, 'eval.ts'), '--case', ''],
    { encoding: 'utf8', env: { PATH: process.env.PATH, ...keys } }
  );
  expect(stderr).toContain('No eval case with id "".');
  expect(status).toBe(1);
}, 60_000);

it('does not run when another script imports it', () => {
  const { status, stdout, stderr } = start(importer);
  expect({ status, stdout, stderr }).toEqual({
    status: 0,
    stdout: 'function\n',
    stderr: '',
  });
}, 60_000);
