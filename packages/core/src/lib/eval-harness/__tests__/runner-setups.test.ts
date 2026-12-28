import { parseSource } from '../ast';
import { withSetups } from '../runner-setups';

it('settings with a long name are read in linear time', () => {
  const settings = parseSource({
    path: 'vitest.config.ts',
    text: `export default { test: { env: { ${'AI_'.repeat(50_000)}X: 'a' } } };`,
  });
  const since = Date.now();
  const found = withSetups({
    runs: [['a.test.ts', [settings]]],
    mocks: new Map(),
    graph: new Map(),
    sources: new Map(),
  });
  expect(found.get('a.test.ts')?.packages?.size).toBe(0);
  expect(Date.now() - since).toBeLessThan(1000);
});
