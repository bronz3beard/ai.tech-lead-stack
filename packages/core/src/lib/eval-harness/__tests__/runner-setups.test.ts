import { parseSource } from '../ast';
import { withSetups } from '../runner-setups';

it.each([
  ['a long name', `{ env: { ${'AI_'.repeat(50_000)}X: 'a' } }`],
  ['many files', `{ setupFiles: [${"'a',".repeat(200_000)}] }`],
])('settings with %s are read in linear time', (_, test) => {
  const settings = parseSource({
    path: 'vitest.config.ts',
    text: `export default { test: ${test} };`,
  });
  const since = Date.now();
  const found = withSetups({
    runs: [['a.test.ts', [settings]]],
    mocks: new Map(),
    graph: new Map(),
    sources: new Map(),
  });
  expect(found.get('a.test.ts')?.packages?.size).toBe(0);
  expect(Date.now() - since).toBeLessThan(5000);
});
