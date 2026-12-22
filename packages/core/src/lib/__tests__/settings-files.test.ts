/** @jest-environment node */
import { mkdtemp, rm, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { loadSettingsFiles } from '../settings-files';

describe('loadSettingsFiles', () => {
  const NAMES = [
    'toString',
    'constructor',
    'hasOwnProperty',
    'SETTINGS_TEST_X',
  ];
  let dir: string;
  const home = process.env.HOME;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'settings-files-'));
    process.env.HOME = dir;
  });
  afterEach(async () => {
    NAMES.forEach((name) => delete process.env[name]);
    process.env.HOME = home;
    await rm(dir, { recursive: true, force: true });
  });

  it('loads a setting whatever its name, and never replaces one that is set', async () => {
    process.env.SETTINGS_TEST_X = '';
    const text = NAMES.map((name) => `${name}=from-file`).join('\n');
    await writeFile(path.join(dir, '.env'), text);

    await loadSettingsFiles(dir);

    expect(NAMES.map((name) => process.env[name])).toEqual([
      'from-file',
      'from-file',
      'from-file',
      '',
    ]);
  });
});
