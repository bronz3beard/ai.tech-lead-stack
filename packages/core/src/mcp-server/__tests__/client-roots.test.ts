/** @jest-environment node */
import { CLIENT_ROOTS_CACHE_MS, lastGoodRoots } from '../client-roots';

describe('lastGoodRoots (F7)', () => {
  let now = 1_000_000;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  afterAll(() => clock.mockRestore());

  it('keeps the last good answer for a failed query within the window, then drops it', async () => {
    const answers: (string[] | null)[] = [['/work/app'], null, null];
    const roots = lastGoodRoots(async () => answers.shift() ?? null);
    expect(await roots()).toEqual(['/work/app']);
    now += CLIENT_ROOTS_CACHE_MS - 1;
    expect(await roots()).toEqual(['/work/app']);
    now += 1;
    expect(await roots()).toEqual([]);
  });

  it('answers [] for a failed query with no earlier answer, and a new answer wins', async () => {
    const answers: (string[] | null)[] = [null, ['/a'], ['/b']];
    const roots = lastGoodRoots(async () => answers.shift() ?? null);
    expect(await roots()).toEqual([]);
    expect(await roots()).toEqual(['/a']);
    expect(await roots()).toEqual(['/b']);
  });
});
