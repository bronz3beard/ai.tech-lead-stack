/**
 * @file install-record-env.test.ts
 * @description Packs named in the app's start settings (`TLS_PACKS`), for an
 * install that has no `init` record, such as the Claude Desktop extension.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// jest.setup.ts replaces the reader for every core test: take the real one.
const { readInstalledPacks } =
  jest.requireActual<typeof import('../install-record')>('../install-record');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-packs-'));
const missing = path.join(home, 'none.json');
const record = path.join(home, 'installed.json');
fs.writeFileSync(record, JSON.stringify({ packs: ['developer', 'design'] }));

afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

describe('TLS_PACKS', () => {
  it('turns on the packs set to true, as tick boxes send them', async () => {
    await expect(
      readInstalledPacks(missing, 'hr=true,pm=false,design=false')
    ).resolves.toEqual(['developer', 'hr']);
  });

  it.each(['hr,pm', ' HR = 1 , pm=TRUE '])(
    'reads a plain list and other spellings: %s',
    async (value) => {
      await expect(readInstalledPacks(missing, value)).resolves.toEqual([
        'developer',
        'pm',
        'hr',
      ]);
    }
  );

  it('adds to the packs of the record', async () => {
    await expect(readInstalledPacks(record, 'hr')).resolves.toEqual([
      'developer',
      'design',
      'hr',
    ]);
  });

  it('names a pack it does not know and ignores it', async () => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(readInstalledPacks(missing, 'sales,hr')).resolves.toEqual([
      'developer',
      'hr',
    ]);
    expect(said).toHaveBeenCalledWith(expect.stringContaining('sales'));
    said.mockRestore();
  });

  it('is read from the environment when no value is passed', async () => {
    process.env.TLS_PACKS = 'pm';
    try {
      await expect(readInstalledPacks(missing)).resolves.toEqual([
        'developer',
        'pm',
      ]);
    } finally {
      delete process.env.TLS_PACKS;
    }
  });
});
