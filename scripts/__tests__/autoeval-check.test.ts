/**
 * The autoeval script must load. It imports the plan-contract validator from
 * packages/core; a wrong path makes every run fail before any check starts.
 * Importing runs nothing: the script calls `run` only when it is run directly.
 *
 * The file extension is needed: without it Jest resolves the `.mjs` wrapper of
 * the same name, which it cannot load.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { run } = require('../autoeval-check.ts');

describe('autoeval-check', () => {
  test('loads and exports run', () => {
    expect(typeof run).toBe('function');
  });
});
