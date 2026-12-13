/** The control-ladder CLI, run by `scripts/control-ladder.sh`. Exit codes:
 * 0 valid (warnings allowed), 1 a schema or change rule failed, 2 usage or
 * environment error (bad arguments, an unreadable or non-JSON file). */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';

import {
  type Ladder,
  LADDER_REPO_PATH,
  reviewWarning,
} from '../src/lib/control-ladder/control-ladder-schema';
import { checkLadderChange } from '../src/lib/control-ladder/ladder-change';
import {
  LadderSchemaError,
  readLadderFile,
} from '../src/lib/control-ladder/ladder-file';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE =
  'usage: control-ladder validate --base-file <path> [--file <path>] [--today YYYY-MM-DD]';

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
    const options = { file, today, 'base-file': { type: 'string' } } as const;
    return parseArgs({ args, options }).values;
  } catch (error) {
    throw new ExitError(2, [(error as Error).message, USAGE]);
  }
}

/** The ladder to compare with; an unusable baseline is an environment error. */
async function readBase(file: string | undefined): Promise<Ladder> {
  if (!file) throw new ExitError(2, ['--base-file is required', USAGE]);
  return readLadderFile(file).catch((error: Error) => {
    throw new ExitError(2, [`baseline: ${error.message}`]);
  });
}

/** A schema failure is a rule failure (exit 1), and so is deleting the file
 * while the baseline has one (C7); any other read failure is exit 2. */
async function readCurrent(file: string, baseline: Ladder | null) {
  return readLadderFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error instanceof LadderSchemaError) {
      throw new ExitError(1, error.issues);
    }
    if (error.code === 'ENOENT' && baseline) {
      throw new ExitError(1, [`${file} is missing; retire rungs instead`]);
    }
    throw new ExitError(2, [error.message]);
  });
}

async function validate(args: string[]): Promise<void> {
  const values = parseOptions(args);
  if (!z.iso.date().safeParse(values.today).success) {
    throw new ExitError(2, [`--today is not a date: ${values.today}`, USAGE]);
  }
  const baseline = await readBase(values['base-file']);
  const current = await readCurrent(values.file, baseline);
  const problems = checkLadderChange({ baseline, current });
  if (problems.length > 0) throw new ExitError(1, problems);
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
