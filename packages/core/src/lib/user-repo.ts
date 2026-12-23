// The user's repo, never the maintainer's: TLS_REPO in the project's .env (the only name read
// there), then TLS_REPO in the settings (the environment), then git origin; else ask.
import { execFile } from 'child_process';
import * as dotenv from 'dotenv';
import { readFile } from 'fs/promises';
import * as path from 'path';
import { promisify } from 'util';

type From = "the project's .env" | 'your settings' | 'origin';
export type UserRepo =
  { repo: string; from: From } | { repo: null; ask: string };

const REPO = /^(?:[\w.-]+\/)?[\w.-]+\/[\w.-]+$/; // [host/]owner/name, as gh takes it
const ORIGIN =
  /^(?:\w+:\/\/)?(?:[^@/]+@)?([^/:]+)[:/](?:\d+\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/;
const ASK =
  'No repository found: TLS_REPO is not set and the project has no git origin. Ask the user which repository (owner/name) to use, and suggest TLS_REPO="owner/name" in the project\'s .env.';

const gitOrigin = (dir: string) =>
  promisify(execFile)('git', ['-C', dir, 'remote', 'get-url', 'origin']).then(
    ({ stdout }) => stdout.trim(),
    () => null // not a git folder, or no origin
  );

// A dots-only part (`..`) or a trailing `.git` would send gh somewhere else.
const valid = (repo: string) =>
  REPO.test(repo) &&
  !repo.endsWith('.git') &&
  !repo.split('/').some((part) => /^\.+$/.test(part));

const checked = (repo: string, from: From): UserRepo => {
  if (valid(repo)) return { repo, from };
  throw new Error(`TLS_REPO must be owner/name, not "${repo}" (${from}).`);
};

export async function resolveUserRepo({
  projectDir,
  env = process.env,
  origin = gitOrigin,
}: {
  projectDir: string;
  env?: NodeJS.ProcessEnv;
  origin?: (dir: string) => Promise<string | null>;
}): Promise<UserRepo> {
  const text = await readFile(path.join(projectDir, '.env'), 'utf8').catch(
    (error) =>
      ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)
        ? ''
        : Promise.reject(error)
  );
  const fromProject = dotenv.parse(text).TLS_REPO;
  if (fromProject) return checked(fromProject, "the project's .env");
  if (env.TLS_REPO) return checked(env.TLS_REPO, 'your settings');
  const [, host, name] = ORIGIN.exec((await origin(projectDir)) ?? '') ?? [];
  if (!name) return { repo: null, ask: ASK };
  return {
    repo: host === 'github.com' ? name : `${host}/${name}`,
    from: 'origin',
  };
}
