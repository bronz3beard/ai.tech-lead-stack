/** The eval-harness CLI, run by `scripts/eval-harness.sh`. Exit codes: 0 ok,
 * 2 usage or environment (bad command, flag or model class; the ladder is
 * unreadable or invalid), 3 the ladder has no active rungs. Reads files only:
 * no model, network or child process (LR2). */
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { LADDER_REPO_PATH } from '../src/lib/control-ladder/control-ladder-schema';
import { readLadderFile } from '../src/lib/control-ladder/ladder-file';
import { buildInventory } from '../src/lib/eval-harness/inventory';
import { resolveModelClass } from '../src/lib/eval-harness/model-class';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE =
  'usage: eval-harness inventory [--root <dir>] [--model-class small|mid|large] [--ladder <path>]';

/** An expected failure: the message on stderr, then exit `code`. */
function fail(code: 2 | 3, message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function parseOptions(args: string[]) {
  const options = {
    root: { type: 'string', default: process.cwd() },
    'model-class': { type: 'string' },
    ladder: { type: 'string', default: path.join(stackRoot, LADDER_REPO_PATH) },
  } as const;
  try {
    const parsed = parseArgs({ args, options, allowPositionals: true });
    if (parsed.positionals.join(' ') === 'inventory') return parsed.values;
  } catch (error) {
    fail(2, `${(error as Error).message}\n${USAGE}`);
  }
  return fail(2, `unknown command: ${args.join(' ')}\n${USAGE}`);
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
  try {
    return resolveModelClass(sources).mode;
  } catch (error) {
    return fail(2, (error as Error).message);
  }
}

/** The ladder must parse and have an active rung before anything runs. */
async function checkLadder(file: string) {
  const ladder = await readLadderFile(file).catch((error: Error) =>
    fail(2, `ladder: ${error.message}`)
  );
  if (!ladder.rungs.some((rung) => rung.status === 'active')) {
    fail(3, `${file}: no active rungs; run H1`);
  }
}

const values = parseOptions(process.argv.slice(2));
const mode = await resolveMode(values['model-class']);
process.stderr.write(`mode: ${mode}\n`);
await checkLadder(values.ladder);
const root = path.resolve(values.root);
const inventory = await buildInventory({ root, mode });
process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
