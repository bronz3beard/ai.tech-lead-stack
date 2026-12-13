import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type Ladder } from '../control-ladder-schema';
import {
  LadderSchemaError,
  readLadderFile,
  writeLadderFile,
} from '../ladder-file';

const ladder: Ladder = {
  version: 1,
  reviewedAt: '2026-12-12',
  nextReviewDue: '2027-03-12',
  rungs: [
    {
      id: 'CL-A',
      order: 10,
      name: 'rung A',
      deterministic: true,
      kind: 'computational-guide',
      source: 'https://example.com/a',
      addedBy: 'human',
      status: 'proposed',
    },
  ],
};

const invalid = { ...ladder, version: 2 } as unknown as Ladder;

describe('ladder file I/O', () => {
  let file: string;
  beforeEach(async () => {
    file = path.join(await mkdtemp(path.join(tmpdir(), 'ladder-')), 'l.json');
  });

  it('reads and validates a ladder file', async () => {
    await writeFile(file, JSON.stringify(ladder));
    expect(await readLadderFile(file)).toEqual(ladder);
  });

  it('round-trips a ladder, two-space JSON with a final newline', async () => {
    await writeLadderFile(file, ladder);
    expect(await readLadderFile(file)).toEqual(ladder);
    expect(await readFile(file, 'utf8')).toBe(
      `${JSON.stringify(ladder, null, 2)}\n`
    );
  });

  it('writes the given bytes, not a trimmed copy', async () => {
    const padded = { ...ladder, rungs: [{ ...ladder.rungs[0], name: ' A ' }] };
    await writeLadderFile(file, padded);
    expect(await readFile(file, 'utf8')).toContain('"name": " A "');
  });

  it('never writes an invalid ladder and leaves the old file as it was', async () => {
    await writeLadderFile(file, ladder);
    const before = await readFile(file, 'utf8');
    await expect(writeLadderFile(file, invalid)).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it('names the path when the file is not JSON or breaks the schema', async () => {
    await writeFile(file, '{ not json');
    await expect(readLadderFile(file)).rejects.toThrow(
      `${file} is not valid JSON`
    );
    await writeFile(file, JSON.stringify(invalid));
    const failure = await readLadderFile(file).catch((error) => error);
    expect(failure).toBeInstanceOf(LadderSchemaError);
    expect(failure.issues).toEqual([expect.stringMatching(/^version: /)]);
    await expect(readLadderFile(file)).rejects.toThrow(
      `${file} breaks the ladder schema`
    );
  });
});
