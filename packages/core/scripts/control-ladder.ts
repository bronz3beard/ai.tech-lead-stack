/** The control-ladder CLI, run by `scripts/control-ladder.sh`. Exit codes:
 * 0 valid (warnings allowed), 1 a schema rule failed, 2 usage or environment
 * error (bad arguments, an unreadable or non-JSON file). */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';

import {
  LADDER_REPO_PATH,
  reviewWarning,
} from '../src/lib/control-ladder/control-ladder-schema';
import {
  LadderSchemaError,
  readLadderFile,
} from '../src/lib/control-ladder/ladder-file';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE =
  'usage: control-ladder validate [--file <path>] [--today YYYY-MM-DD]';

/** An expected failure: exit 1 prints `::error` annotations, exit 2 plain text. */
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
  const today = {
    type: 'string',
    default: new Date().toISOString().slice(0, 10),
  } as const;
  try {
    return parseArgs({ args, options: { file, today } }).values;
  } catch (error) {
    throw new ExitError(2, [(error as Error).message, USAGE]);
  }
}

async function validate(args: string[]): Promise<void> {
  const values = parseOptions(args);
  if (!z.iso.date().safeParse(values.today).success) {
    throw new ExitError(2, [`--today is not a date: ${values.today}`, USAGE]);
  }
  const current = await readLadderFile(values.file).catch((error: Error) => {
    throw error instanceof LadderSchemaError
      ? new ExitError(1, error.issues)
      : new ExitError(2, [error.message]);
  });
  const warning = reviewWarning({ ladder: current, today: values.today });
  if (warning) console.log(`::warning file=${LADDER_REPO_PATH}::${warning}`);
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
  for (const line of failure.lines) {
    console.error(
      failure.code === 1 ? `::error file=${LADDER_REPO_PATH}::${line}` : line
    );
  }
  process.exitCode = failure.code;
}
