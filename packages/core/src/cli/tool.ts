/**
 * `tech-lead-stack tool <name> [args]`: runs one of the scripts the package
 * ships (NPM_TOOLS) with the current Node, and passes its exit code on. A
 * project set up from npm reaches it through `./.ai/rtk-run run <name>`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { NPM_TOOLS } from '../install/rtk-run.mjs';

/**
 * The nearest `scripts/<file>` at or above this file: the package root when
 * installed from npm, the repository root in a clone.
 */
function findScript(file: string): string | null {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(dir, 'scripts', file);
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function runTool({ args }: { args: string[] }): number {
  const [name = '', ...rest] = args;
  const tools: Record<string, string> = NPM_TOOLS;
  if (!Object.hasOwn(tools, name)) {
    console.error(`Give one of these tools: ${Object.keys(tools).join(', ')}.`);
    return 2;
  }
  const script = findScript(tools[name]);
  if (!script) {
    console.error(`This install has no scripts/${tools[name]}.`);
    return 2;
  }
  const { error, status } = spawnSync(process.execPath, [script, ...rest], {
    stdio: 'inherit',
  });
  if (error) console.error(`Could not start ${name}: ${error.message}`);
  return status ?? 1;
}
