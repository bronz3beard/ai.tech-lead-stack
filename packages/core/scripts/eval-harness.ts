/** The eval-harness CLI, run by `scripts/eval-harness.sh`. Exit codes: 0 ok,
 * 2 usage or environment (bad command, flag, model class, `--now` or
 * `--max-bytes`; the ladder is unreadable, invalid or lacks a required-controls
 * rung; no `graph.json` to summarise), 3 the ladder has no active rungs, 41 the
 * output cannot fit `--max-bytes`. `inventory` prints; `run` writes
 * `graph.json` and `report.md` under the target's
 * `.ai/output/eval-harness/<date>/`; `summary` prints the latest ranked gaps,
 * byte-capped (LR4). No model, network or child process (LR2). */
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { LADDER_REPO_PATH } from '../src/lib/control-ladder/control-ladder-schema';
import { readLadderFile } from '../src/lib/control-ladder/ladder-file';
import { CapExceeded, capJson } from '../src/lib/eval-harness/cap';
import { buildInventory } from '../src/lib/eval-harness/inventory';
import { resolveModelClass } from '../src/lib/eval-harness/model-class';
import { assertTableIdsInLadder } from '../src/lib/eval-harness/required-controls';
import { renderReport } from '../src/lib/eval-harness/report';
import {
  readLatestGraph,
  runHarness,
  writeOutput,
} from '../src/lib/eval-harness/run-harness';

const stackRoot = fileURLToPath(new URL('../../..', import.meta.url));
const USAGE =
  'usage: eval-harness inventory|run|summary [--root <dir>] [--model-class small|mid|large] [--ladder <path>] [--now <iso datetime>] [--max-bytes <n>]';
const COMMANDS = ['inventory', 'run', 'summary'] as const;

/** An expected failure: the message on stderr, then exit `code`. */
function fail(code: 2 | 3 | 41, message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function parseOptions(args: string[]) {
  const options = {
    root: { type: 'string', default: process.cwd() },
    'model-class': { type: 'string' },
    ladder: { type: 'string', default: path.join(stackRoot, LADDER_REPO_PATH) },
    now: { type: 'string' },
    'max-bytes': { type: 'string', default: '8000' },
  } as const;
  try {
    const { positionals, values } = parseArgs({
      args,
      options,
      allowPositionals: true,
    });
    const command = COMMANDS.find((c) => positionals.join(' ') === c);
    if (command) return { command, values };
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

/** The run's clock: `--now` (ISO datetime with offset) or the current time. */
function runDate(now: string | undefined): Date {
  if (now === undefined) return new Date();
  if (!z.iso.datetime({ offset: true }).safeParse(now).success)
    fail(2, `--now: not an ISO datetime with offset: ${now}\n${USAGE}`);
  return new Date(now);
}

/** The ladder must parse and have an active rung before anything runs. */
async function checkLadder(file: string) {
  const ladder = await readLadderFile(file).catch((error: Error) =>
    fail(2, `ladder: ${error.message}`)
  );
  if (!ladder.rungs.some((rung) => rung.status === 'active')) {
    fail(3, `${file}: no active rungs; run H1`);
  }
  return ladder;
}

/** `--max-bytes`: a positive integer. */
function maxBytesOf(text: string): number {
  const parsed = z.coerce.number().int().positive().safeParse(text);
  if (!parsed.success)
    fail(2, `--max-bytes: not a positive integer: ${text}\n${USAGE}`);
  return parsed.data;
}

/** Ranked gaps from the latest `graph.json`, lowest priority dropped first. */
async function summary(root: string, maxBytes: number) {
  const graph = await readLatestGraph(root).catch((error: Error) =>
    fail(2, error.message)
  );
  const value = {
    generatedAt: graph.generatedAt,
    mode: graph.mode,
    sources: graph.sources.map((s) => ({ id: s.id, status: s.status })),
    gapCount: graph.gaps.length,
    gaps: graph.gaps,
    checks: graph.checks,
    couldNotSee: graph.couldNotSee,
  };
  const dropOrder = ['gaps', 'checks', 'couldNotSee'];
  try {
    process.stdout.write(`${capJson({ value, maxBytes, dropOrder })}\n`);
  } catch (error) {
    if (error instanceof CapExceeded) fail(41, error.message);
    throw error;
  }
}

const { command, values } = parseOptions(process.argv.slice(2));
const root = path.resolve(values.root);
const mode = await resolveMode(values['model-class']);
process.stderr.write(`mode: ${mode}\n`);
const ladder = await checkLadder(values.ladder);
if (command === 'inventory') {
  const inventory = await buildInventory({ root, mode });
  process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
} else if (command === 'summary') {
  await summary(root, maxBytesOf(values['max-bytes']));
} else {
  const now = runDate(values.now);
  try {
    assertTableIdsInLadder(ladder);
  } catch (error) {
    fail(2, `ladder: ${(error as Error).message}`);
  }
  const graph = await runHarness({ root, mode, ladder, now });
  const kinds = new Map(ladder.rungs.map((r) => [r.id, r.kind]));
  const outputs = [
    ['graph', 'graph.json', `${JSON.stringify(graph, null, 2)}\n`],
    ['report', 'report.md', renderReport({ graph, kinds })],
  ] as const;
  for (const [label, name, text] of outputs) {
    const file = await writeOutput({ root, now, name, text });
    process.stdout.write(`${label}: ${file}\n`);
  }
}
