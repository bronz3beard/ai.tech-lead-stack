import { parseSource } from '../ast';
import { withSetups } from '../runner-setups';
import { timeOf } from './fixtures/time-of';

it.each([
  ['a long name', `{ env: { ${'AI_'.repeat(50_000)}X: 'a' } }`],
  ['many files', `{ setupFiles: [${"'a',".repeat(200_000)}] }`],
])('settings with %s are read in linear time', (_, test) => {
  const settings = parseSource({
    path: 'vitest.config.ts',
    text: `export default { test: ${test} };`,
  });
  const read = () =>
    withSetups({
      runs: [['a.test.ts', [settings]]],
      mocks: new Map(),
      graph: new Map(),
      sources: new Map(),
    });
  expect(timeOf(read)).toBeLessThan(5000);
  expect(read().get('a.test.ts')?.packages?.size).toBe(0);
});
