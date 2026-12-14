/** The control-ladder CLI, run by `scripts/control-ladder.sh`. Exit codes:
 * 0 valid (warnings allowed), 1 a schema or change rule failed, 2 usage or
 * environment error (bad arguments, an unreadable or non-JSON file). */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';

import {
  type Ladder,
  LADDER_REPO_PATH,
  reviewWarning,
} from '../src/lib/control-ladder/control-ladder-schema';
import { ownersOf } from '../src/lib/control-ladder/codeowners';
import {
  gitUserName,
  readBaseline,
} from '../src/lib/control-ladder/git-baseline';
import {
  actionExitCode,
  assertInteractive,
  runLadderAction,
} from '../src/lib/control-ladder/ladder-actions';
import {
  checkLadderChange,
  checkTransitionAuthor,
  statusChanges,
} from '../src/lib/control-ladder/ladder-change';
import {
  LadderSchemaError,
  readLadderFile,
} from '../src/lib/control-ladder/ladder-file';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE = [
  'usage: control-ladder validate (--base-ref <ref> | --base-file <path>) [--file <path>] [--today YYYY-MM-DD] [--pr-author <login> [--codeowners <path>]]',
  '       control-ladder activate <id> [--file <path>] [--today YYYY-MM-DD]',
  '       control-ladder retire <id> --reason <text> [--file <path>] [--today YYYY-MM-DD]',
].join('\n');
const file = {
  type: 'string',
  default: path.join(stackRoot, LADDER_REPO_PATH),
} as const;
const today = {
  type: 'string',
  default: new Date().toISOString().slice(0, 10),
} as const;

type Action = 'activate' | 'retire';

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
  try {
    const text = { type: 'string' } as const;
    const codeowners = {
      type: 'string',
      default: path.join(stackRoot, '.github/CODEOWNERS'),
    } as const;
    const options = {
      ...{ file, today, codeowners, 'pr-author': text },
      ...{ 'base-ref': text, 'base-file': text },
    };
    return parseArgs({ args, options }).values;
  } catch (error) {
    throw new ExitError(2, [(error as Error).message, USAGE]);
  }
}

/** The ladder to compare with (null: none at the ref) and the line naming it. */
async function readBase(values: { 'base-ref'?: string; 'base-file'?: string }) {
  const { 'base-ref': ref, 'base-file': file } = values;
  if (Boolean(ref) === Boolean(file)) {
    throw new ExitError(2, ['give one of --base-ref or --base-file', USAGE]);
  }
  try {
    if (file) return { ladder: await readLadderFile(file), label: file };
    const { commit, ladder } = await readBaseline({ ref: ref as string });
    if (ladder) return { ladder, label: `${commit} (${ref})` };
    return {
      ladder,
      label: `no ladder at ${ref}, compared with an empty ladder`,
    };
  } catch (error) {
    throw new ExitError(2, [`baseline: ${(error as Error).message}`]);
  }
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

/** The owners of the ladder file; an unreadable or unclear CODEOWNERS is exit 2. */
async function ladderOwners(codeowners: string): Promise<string[]> {
  try {
    const text = await readFile(codeowners, 'utf8');
    return ownersOf({ codeowners: text, path: LADDER_REPO_PATH });
  } catch (error) {
    throw new ExitError(2, [`${codeowners}: ${(error as Error).message}`]);
  }
}

function checkToday(value: string) {
  if (!z.iso.date().safeParse(value).success) {
    throw new ExitError(2, [`--today is not a date: ${value}`, USAGE]);
  }
}

/** `<id>`, and for retire a non-blank `--reason`; anything else is exit 2. */
function parseAction(action: Action, args: string[]) {
  let parsed;
  try {
    const options = { file, today, reason: { type: 'string' } } as const;
    parsed = parseArgs({ args, options, allowPositionals: true });
  } catch (error) {
    throw new ExitError(2, [(error as Error).message, USAGE]);
  }
  const { positionals, values } = parsed;
  if (positionals.length !== 1) {
    throw new ExitError(2, [`${action} takes one rung id`, USAGE]);
  }
  if (action === 'retire' && !values.reason?.trim()) {
    throw new ExitError(2, ['retire needs --reason <text>', USAGE]);
  }
  if (action === 'activate' && values.reason !== undefined) {
    throw new ExitError(2, ['activate takes no --reason', USAGE]);
  }
  checkToday(values.today);
  return { ...values, id: positionals[0] };
}

/** Arguments, then the terminal check, before the ladder is read. */
async function act(action: Action, args: string[]): Promise<void> {
  const {
    id,
    file: ladderFile,
    today: day,
    reason,
  } = parseAction(action, args);
  try {
    assertInteractive({
      stdinIsTTY: process.stdin.isTTY === true,
      stdoutIsTTY: process.stdout.isTTY === true,
    });
  } catch (error) {
    throw new ExitError(1, [(error as Error).message]);
  }
  await readCurrent(ladderFile, null);
  const actor = await gitUserName().catch((error: Error) => {
    throw new ExitError(2, [error.message]);
  });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const ask = (question: string) => rl.question(question);
    const input = { file: ladderFile, action, id, reason, actor, today: day };
    if (!(await runLadderAction({ ...input, ask }))) {
      throw new ExitError(1, [`answer did not match ${id}; nothing written`]);
    }
  } catch (error) {
    if (error instanceof ExitError) throw error;
    throw new ExitError(actionExitCode(error), [(error as Error).message]);
  } finally {
    rl.close();
  }
  console.log(`${id} ${action}d; commit ${LADDER_REPO_PATH} and open a PR`);
}

async function validate(args: string[]): Promise<void> {
  const values = parseOptions(args);
  checkToday(values.today);
  const { ladder: baseline, label } = await readBase(values);
  console.log(`baseline: ${label}`);
  const current = await readCurrent(values.file, baseline);
  const problems = checkLadderChange({ baseline, current });
  if (problems.length > 0) throw new ExitError(1, problems);
  const author = values['pr-author'];
  let authorCheck = 'author check: not run (no --pr-author)';
  if (author !== undefined) {
    if (!author.trim()) throw new ExitError(2, ['--pr-author is empty', USAGE]);
    const owners = await ladderOwners(values.codeowners);
    const refused = checkTransitionAuthor({
      baseline,
      current,
      author,
      owners,
    });
    if (refused.length > 0) throw new ExitError(1, refused);
    authorCheck = `author check: passed for ${author} (owners: ${owners.join(', ')})`;
  }
  const warning = reviewWarning({ ladder: current, today: values.today });
  if (warning) console.log(`::warning file=${LADDER_REPO_PATH}::${warning}`);
  const count = (status: string) =>
    current.rungs.filter((r) => r.status === status).length;
  console.log(
    `control ladder valid: ${current.rungs.length} rungs (${count('active')} active, ${count('proposed')} proposed, ${count('retired')} retired)`
  );
  for (const { rung, was } of statusChanges({ baseline, current })) {
    if (rung.status === 'proposed') continue; // C5 has already failed it
    const by = rung.status === 'active' ? rung.approvedBy : rung.retiredBy;
    console.log(`${rung.id} ${was}→${rung.status} by ${by}`);
  }
  console.log(authorCheck);
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'validate') await validate(rest);
  else if (command === 'activate' || command === 'retire') {
    await act(command, rest);
  } else throw new ExitError(2, [USAGE]);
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
