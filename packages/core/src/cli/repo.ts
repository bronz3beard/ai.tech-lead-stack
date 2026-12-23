/**
 * `tech-lead-stack repo`: the user's repository from the one resolver that
 * skills, scripts and the CLI share (lib/user-repo.ts), so a skill step calls
 * this instead of repeating the lookup order.
 * Exit 0: owner/name on stdout. Exit 1: none found; what to ask the user is on
 * stderr. Exit 2: TLS_REPO is not owner/name.
 */
import { resolveUserRepo } from '../lib/user-repo.js';

export async function runRepo({
  cwd,
  env,
}: {
  cwd: string;
  env: NodeJS.ProcessEnv;
}): Promise<number> {
  const found = await resolveUserRepo({ projectDir: cwd, env }).catch(
    (error: Error) => error
  );
  if (found instanceof Error) {
    console.error(found.message);
    return 2;
  }
  if (found.repo === null) {
    console.error(found.ask);
    return 1;
  }
  console.log(found.repo);
  return 0;
}
