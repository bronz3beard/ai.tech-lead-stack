/** The control-ladder CLI, run by `scripts/control-ladder.sh`. Exit codes: 0 valid,
 * 2 usage or environment error (bad arguments, an unreadable or non-JSON file). */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { LADDER_REPO_PATH } from '../src/lib/control-ladder/control-ladder-schema';
import { readLadderFile } from '../src/lib/control-ladder/ladder-file';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE = 'usage: control-ladder validate [--file <path>]';

/** An expected failure: its lines go to stderr and its code becomes the exit code. */
class ExitError extends Error {
  constructor(
    readonly code: 1 | 2,
    readonly lines: string[]
  ) {
    super(lines.join('\n'));
  }
}

/** Bad arguments are a usage error: the parser's message, then the usage line. */
function parseOptions(args: string[]) {
  const file = {
    type: 'string',
    default: path.join(stackRoot, LADDER_REPO_PATH),
  } as const;
  try {
    return parseArgs({ args, options: { file } }).values;
  } catch (error) {
    throw new ExitError(2, [(error as Error).message, USAGE]);
  }
}

async function validate(args: string[]): Promise<void> {
  const values = parseOptions(args);
  const current = await readLadderFile(values.file);
  const count = (status: string) =>
    current.rungs.filter((r) => r.status === status).length;
  console.log(
    `control ladder valid: ${current.rungs.length} rungs (${count('active')} active, ${count('proposed')} proposed, ${count('retired')} retired)`
  );
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command !== 'validate') throw new ExitError(2, [USAGE]);
  await validate(rest);
} catch (error) {
  const failure =
    error instanceof ExitError ? error : new ExitError(2, [String(error)]);
  for (const line of failure.lines) console.error(line);
  process.exitCode = failure.code;
}
