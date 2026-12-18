#!/usr/bin/env node
/**
 * Applies pending database migrations before a production dashboard build, so
 * the deployed code never runs against an older schema.
 *
 * Why: the build never ran migrations, and `npm run db:migrate` was a manual
 * step. On 2026-12-17 production missed one (`event_domain`), so /dashboard
 * crashed and every new event failed to write until it was applied by hand.
 *
 * Only a Vercel production build migrates (VERCEL_ENV=production). Preview
 * builds of unmerged branches must never change the production database, and
 * local builds skip too. A failed migration fails the build, so Vercel keeps
 * serving the last good deploy.
 *
 * Usage: the first step of apps/dashboard's "build" script.
 */
import { spawnSync } from 'node:child_process';
import { isMain } from './lib/is-main.mjs';

const TAG = '[migrate-on-deploy]';
/** The same command as the root `db:migrate` script. */
export const MIGRATE = [
  '--filter',
  '@zenithfoundry/tech-lead-stack',
  'exec',
  'prisma',
  'migrate',
  'deploy',
];

/** @returns {number} the exit code. `run` is injectable for tests. */
export function migrateOnDeploy({
  env = process.env,
  run = spawnSync,
  log = console,
} = {}) {
  if (env.VERCEL_ENV !== 'production') {
    log.log(
      `${TAG} Skipped: not a Vercel production build (VERCEL_ENV=${env.VERCEL_ENV ?? 'unset'}).`
    );
    return 0;
  }
  if (!env.DATABASE_URL) {
    log.error(
      `${TAG} DATABASE_URL is not set for this production build, so migrations cannot run.`
    );
    return 1;
  }
  const result = run('pnpm', MIGRATE, { stdio: 'inherit', env });
  if (result.status !== 0) {
    log.error(
      `${TAG} prisma migrate deploy failed; the build stops so the app never runs on an older schema.`
    );
    return result.status ?? 1;
  }
  return 0;
}

if (isMain(import.meta.url)) process.exit(migrateOnDeploy());
