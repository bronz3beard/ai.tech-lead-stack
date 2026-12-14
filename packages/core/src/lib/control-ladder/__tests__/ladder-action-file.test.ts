import {
  chmod,
  copyFile,
  mkdtemp,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { actionExitCode, runLadderAction } from '../ladder-actions';
import { LadderSchemaError } from '../ladder-file';

const FIXTURE = path.join(__dirname, 'fixtures', 'ladder-three-statuses.json');

/** A temp copy of the fixture, the action's common arguments, and the bytes before. */
async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'ladder-'));
  const file = path.join(dir, 'ladder.json');
  await copyFile(FIXTURE, file);
  const ask = jest.fn(async (_question: string) => 'CL-P');
  const args = { file, id: 'CL-P', actor: 'me', today: '2026-12-13', ask };
  return { file, ask, args, before: await readFile(file, 'utf8') };
}

beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('runLadderAction', () => {
  it('asks for the id, then writes the change when the answer matches', async () => {
    const { file, ask, args } = await setup();
    await expect(
      runLadderAction({ ...args, action: 'activate' })
    ).resolves.toBe(true);
    expect(ask).toHaveBeenCalledWith('Type CL-P to activate: ');
    const rung = JSON.parse(await readFile(file, 'utf8')).rungs[0];
    expect(rung).toMatchObject({
      status: 'active',
      approvedBy: 'me',
      approvedAt: '2026-12-13',
    });
  });
  it.each(['', 'cl-p', 'CL-A', 'yes'])(
    'answer "%s" leaves the file byte-identical',
    async (answer) => {
      const { file, ask, args, before } = await setup();
      ask.mockResolvedValue(answer);
      await expect(
        runLadderAction({ ...args, action: 'retire', reason: 'x' })
      ).resolves.toBe(false);
      expect(await readFile(file, 'utf8')).toBe(before);
    }
  );
  it('refuses an illegal action before asking, and writes nothing', async () => {
    const { file, ask, args, before } = await setup();
    await expect(
      runLadderAction({ ...args, id: 'CL-R', action: 'activate' })
    ).rejects.toThrow('CL-R');
    await expect(
      runLadderAction({ ...args, action: 'retire', reason: ' ' })
    ).rejects.toThrow('reason');
    expect(ask).not.toHaveBeenCalled();
    expect(await readFile(file, 'utf8')).toBe(before);
  });
});

describe('actionExitCode', () => {
  /** The error a rejected action produced. */
  const failure = (action: Promise<boolean>) =>
    action.then(
      () => new Error('resolved'),
      (error: unknown) => error
    );

  it('is 2 when reading or writing the file fails', async () => {
    const { file, args } = await setup();
    const dir = path.dirname(file);
    const missing = path.join(dir, 'missing.json');
    const action = { ...args, action: 'activate' } as const;
    expect(
      actionExitCode(
        await failure(runLadderAction({ ...action, file: missing }))
      )
    ).toBe(2);
    await chmod(dir, 0o555); // the write of ladder.json.tmp fails: EACCES
    const unwritable = await failure(runLadderAction(action));
    await chmod(dir, 0o755);
    expect((unwritable as NodeJS.ErrnoException).code).toBe('EACCES');
    expect(actionExitCode(unwritable)).toBe(2);
  });

  it('is 1 for a refusal, a schema failure or a closed prompt', async () => {
    const { file, args } = await setup();
    const refused = runLadderAction({
      ...args,
      id: 'CL-R',
      action: 'activate',
    });
    expect(actionExitCode(await failure(refused))).toBe(1);
    await writeFile(file, '{"version": 1}\n');
    const broken = await failure(
      runLadderAction({ ...args, action: 'activate' })
    );
    expect(broken).toBeInstanceOf(LadderSchemaError);
    expect(actionExitCode(broken)).toBe(1);
    const closed = Object.assign(new Error('readline was closed'), {
      code: 'ERR_USE_AFTER_CLOSE',
    });
    expect(actionExitCode(closed)).toBe(1);
  });
});
