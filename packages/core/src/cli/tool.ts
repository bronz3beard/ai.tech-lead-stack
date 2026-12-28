/**
 * `tech-lead-stack tool <name> [args]`: runs one of the scripts the package
 * ships (NPM_TOOLS) with the current Node, and passes its exit code on. A
 * project set up from npm reaches it through `./.ai/rtk-run run <name>`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { NPM_TOOLS } from '../install/rtk-run.mjs';
import { packageRoot } from '../install/version.mjs';

/**
 * `scripts/<file>` of this package, or `dist/<file>` for a tool that is built,
 * and nowhere else. From npm both are in the package root, and two folders up
 * is the user's project. In a clone the package is `packages/core`, and the
 * scripts are in the repository root, two folders up; only then is that folder
 * looked at.
 */
async function findScript(file: string): Promise<string | null> {
  const root = await packageRoot();
  const parent = path.basename(path.dirname(root));
  const clone = parent === 'packages' && path.basename(root) === 'core';
  const folders = clone ? [root, path.resolve(root, '../..')] : [root];
  const candidates = [
    ...folders.map((dir) => path.join(dir, 'scripts', file)),
    path.join(root, 'dist', file),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export async function runTool({ args }: { args: string[] }): Promise<number> {
  const [name = '', ...rest] = args;
  const tools: Record<string, string> = NPM_TOOLS;
  if (!Object.hasOwn(tools, name)) {
    console.error(`Give one of these tools: ${Object.keys(tools).join(', ')}.`);
    return 2;
  }
  const script = await findScript(tools[name]);
  if (!script) {
    console.error(`This install has no ${tools[name]} in scripts/ or dist/.`);
    return 2;
  }
  const { error, status } = spawnSync(process.execPath, [script, ...rest], {
    stdio: 'inherit',
  });
  if (error) console.error(`Could not start ${name}: ${error.message}`);
  return status ?? 1;
}
