import { growthOf } from './fixtures/time-of';

/** Runs `growthOf` on a clock of its own: each run takes the next of `times`. */
function growthWith(times: number[]) {
  const asked: number[] = [];
  let now = 0;
  jest.spyOn(process, 'threadCpuUsage').mockImplementation((from) => ({
    user: from ? now - from.user : now,
    system: 0,
  }));
  const growth = growthOf(1_000, (size) => {
    asked.push(size);
    now += times[asked.length - 1];
  });
  return { growth, runs: asked.length, asked };
}
afterEach(() => jest.restoreAllMocks());

it('compares four times the size with the size, and asks once when that is fast', () => {
  expect(growthWith([400, 100])).toEqual({
    growth: 4,
    runs: 2,
    asked: [4_000, 1_000],
  });
});

it('asks again when one run was slow, and takes the fastest of each size', () => {
  expect(growthWith([1_200, 100, 400, 110])).toMatchObject({
    growth: 4,
    runs: 4,
  });
});

it('still says that work is slow when it is slow each time', () => {
  // A small run that was slow by chance does not hide it.
  expect(growthWith([1_600, 100, 1_700, 200, 1_650, 100])).toMatchObject({
    growth: 16,
    runs: 6,
  });
});
