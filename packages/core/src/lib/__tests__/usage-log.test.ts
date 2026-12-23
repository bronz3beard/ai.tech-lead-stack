/** @jest-environment node */
import * as fsp from 'fs/promises';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { recordUsage } from '../usage-log';

// Jest's process.env is its own copy: os.homedir() would read the real HOME.
jest.mock('os', () => ({ ...jest.requireActual('os'), homedir: jest.fn() }));
jest.mock('fs/promises', () => {
  const actual = jest.requireActual('fs/promises');
  return { ...actual, rename: jest.fn(actual.rename) };
});

describe('the local usage log', () => {
  let home: string;
  const lines = async (file: string) =>
    (await readFile(file, 'utf8'))
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
  const use = {
    skill: 'plan',
    method: 'tools/call',
    outcome: 'loaded',
  } as const;
  const on = { TLS_USAGE_LOG: '1' };

  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'usage-log-'));
    jest.mocked(os.homedir).mockReturnValue(home);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(home, { recursive: true, force: true });
  });

  it('writes nothing while TLS_USAGE_LOG is off', async () => {
    await recordUsage({ ...use, durationMs: 1 }, {});
    expect(await readdir(home)).toEqual([]);
  });

  it('writes one line to ~/.tech-lead-stack/usage.jsonl, or TLS_USAGE_LOG_FILE', async () => {
    const file = path.join(home, 'eval', 'run.jsonl');
    const entry = { ...use, durationMs: 1, project: 'p' };
    await recordUsage(entry, on);
    await recordUsage(entry, { ...on, TLS_USAGE_LOG_FILE: file });
    await recordUsage(entry, {
      ...on,
      TLS_USAGE_LOG_FILE: file,
      TLS_USAGE_LOG_PROJECT: '1',
    });
    const [line] = await lines(path.join(home, '.tech-lead-stack/usage.jsonl'));
    expect(line).toEqual({ ...use, durationMs: 1, time: expect.any(String) });
    expect((await lines(file)).map((l) => l.project)).toEqual([undefined, 'p']);
  });

  it('over 5 MB moves the log to usage.1.jsonl once, and ignores a log another server moved', async () => {
    const file = path.join(home, 'usage.jsonl');
    const full = 'x'.repeat(5 * 1024 * 1024 + 1);
    await writeFile(file, full);
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    const env = { ...on, TLS_USAGE_LOG_FILE: file };
    const entry = { ...use, durationMs: 1 };
    await Promise.all([recordUsage(entry, env), recordUsage(entry, env)]);
    expect((await stat(path.join(home, 'usage.1.jsonl'))).size).toBe(
      full.length
    );
    expect(await lines(file)).toHaveLength(2);

    await writeFile(file, full);
    const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
    jest.mocked(fsp.rename).mockRejectedValueOnce(gone);
    await recordUsage(entry, env);
    expect(said).not.toHaveBeenCalled();
  });

  it('says on stderr when it cannot write, and never throws', async () => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => {});
    await writeFile(path.join(home, 'a-file'), '');
    const file = path.join(home, 'a-file', 'u.jsonl');
    const entry = { ...use, durationMs: 1 };
    await recordUsage(entry, { ...on, TLS_USAGE_LOG_FILE: file });
    expect(said).toHaveBeenCalledWith(
      expect.stringMatching(/^\[tls\] usage log not written: /)
    );
  });
});
