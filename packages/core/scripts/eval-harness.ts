/** The eval-harness CLI, run by `scripts/eval-harness.sh`. Reads files only:
 * no model, network or child process (LR2). */
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { buildInventory } from '../src/lib/eval-harness/inventory';
import { resolveModelClass } from '../src/lib/eval-harness/model-class';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE =
  'usage: eval-harness inventory [--root <dir>] [--model-class small|mid|large]';

function parseOptions(args: string[]) {
  const options = {
    root: { type: 'string', default: process.cwd() },
    'model-class': { type: 'string' },
  } as const;
  const parsed = parseArgs({ args, options, allowPositionals: true });
  if (parsed.positionals.join(' ') === 'inventory') return parsed.values;
  throw new Error(`unknown command: ${args.join(' ')}\n${USAGE}`);
}

/** A missing `.env` is no source; any other read error fails. */
async function envText(file: string): Promise<string | undefined> {
  return readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
}

/** The flag, the env, the stack `.env`, then `~/.tech-lead-stack/.env`; never
 * the cwd `.env`, which belongs to the target repo. */
async function resolveMode(flag: string | undefined) {
  const home = path.join(os.homedir(), '.tech-lead-stack', '.env');
  const sources = {
    flag,
    env: process.env.LOCAL_MODEL_CLASS,
    stackEnvText: await envText(path.join(stackRoot, '.env')),
    homeEnvText: await envText(home),
  };
  return resolveModelClass(sources).mode;
}

const values = parseOptions(process.argv.slice(2));
const mode = await resolveMode(values['model-class']);
process.stderr.write(`mode: ${mode}\n`);
const root = path.resolve(values.root);
const inventory = await buildInventory({ root, mode });
process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
