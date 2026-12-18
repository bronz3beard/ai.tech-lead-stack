import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { MIGRATE, migrateOnDeploy } from '../migrate-on-deploy.mjs';

/** Records calls instead of running pnpm; never touches a database. */
function fakeRun(status) {
  const calls = [];
  const run = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { status };
  };
  return { run, calls };
}
const quiet = { log() {}, error() {} };

describe('migrateOnDeploy', () => {
  test('a production build runs prisma migrate deploy and passes when it succeeds', () => {
    const { run, calls } = fakeRun(0);
    const env = { VERCEL_ENV: 'production', DATABASE_URL: 'postgres://x' };
    assert.equal(migrateOnDeploy({ env, run, log: quiet }), 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'pnpm');
    assert.deepEqual(calls[0].args, MIGRATE);
    assert.deepEqual(MIGRATE.slice(-3), ['prisma', 'migrate', 'deploy']);
  });

  test('a failed migration fails the build', () => {
    const { run } = fakeRun(1);
    const env = { VERCEL_ENV: 'production', DATABASE_URL: 'postgres://x' };
    assert.equal(migrateOnDeploy({ env, run, log: quiet }), 1);
  });

  test('a production build with no DATABASE_URL fails instead of skipping', () => {
    const { run, calls } = fakeRun(0);
    assert.equal(
      migrateOnDeploy({ env: { VERCEL_ENV: 'production' }, run, log: quiet }),
      1
    );
    assert.equal(calls.length, 0);
  });

  test('preview and local builds never migrate, so an unmerged branch cannot change production', () => {
    for (const env of [
      { VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://x' },
      { DATABASE_URL: 'postgres://x' },
    ]) {
      const { run, calls } = fakeRun(0);
      assert.equal(migrateOnDeploy({ env, run, log: quiet }), 0);
      assert.equal(calls.length, 0);
    }
  });
});
