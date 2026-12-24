/**
 * @jest-environment node
 */
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { outboxFor } from '../event-outbox';

const NOW = 1_800_000_000_000;

describe('waiting', () => {
  let home: string;
  beforeEach(async () => {
    home = await mkdtemp(path.join(os.tmpdir(), 'tls-outbox-'));
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await rm(home, { recursive: true, force: true });
  });

  /** An outbox with one event saved `ms` after `NOW` (fractions kept). */
  async function savedAfterNow(ms: number) {
    const outbox = outboxFor('https://dash.example/api/events', home);
    await outbox.save('one', '{}');
    const folder = path.join(home, '.tech-lead-stack/events/dash.example');
    const seconds = (NOW + ms) / 1000;
    await utimes(path.join(folder, 'one.json'), seconds, seconds);
    return outbox;
  }

  it('lists a file saved within the current millisecond', async () => {
    const outbox = await savedAfterNow(0.6);

    expect(await outbox.waiting()).toEqual(['one']);
  });

  it('leaves out a file newer than the age limit', async () => {
    const outbox = await savedAfterNow(-999);

    expect(await outbox.waiting(1_000)).toEqual([]);
    expect(await outbox.waiting(999)).toEqual(['one']);
  });
});
