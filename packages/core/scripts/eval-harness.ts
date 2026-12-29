/** The eval-harness CLI, run by `scripts/eval-harness.sh`. Exit codes: 0 ok,
 * 1 a model pass failed validation (`merge`; fix it once, then it is dropped),
 * 2 usage or environment (bad command, flag, model class, `--now` or
 * `--max-bytes`; no folder at `--root`; the ladder is unreadable, invalid or lacks a required-controls
 * rung; no `graph.json` to read; an unknown touchpoint; `.tls` or a folder in it is a
 * link or a file), 3 the ladder has no active rungs, 4 no
 * code file and no touchpoint under `--root` (a report would cover nothing), 41 the
 * output cannot fit `--max-bytes`. `inventory` and `run` print the discovered stack on stderr;
 * `inventory` prints; `run` writes
 * `graph.json` and `report.md` under the target's
 * `.tls/output/eval-harness/<date>/`; `summary` prints the latest grouped entries and ranked gaps and
 * `show <place>` one place's subgraph, both byte-capped (LR4);
 * full mode only: `pass-prompt <place>` writes one model-pass prompt,
 * `pass-wrap <place>` wraps the model's raw answer, and `merge` validates the answers and rewrites `report.md` (LR5). No model,
 * network or child process (LR2). */
import { access, readdir, readFile, realpath, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import { sensitiveReason } from '../src/lib/code-index/sensitive-files';
import { LADDER_REPO_PATH } from '../src/lib/control-ladder/control-ladder-schema';
import { readLadderFile } from '../src/lib/control-ladder/ladder-file';
import { CapExceeded, capJson } from '../src/lib/eval-harness/cap';
import {
  entryView,
  rankedEntries,
  topEntries,
} from '../src/lib/eval-harness/gap-groups';
import { gitIgnores } from '../src/lib/eval-harness/git-ignored';
import type { GraphFile } from '../src/lib/eval-harness/graph-schema';
import { buildInventory } from '../src/lib/eval-harness/inventory';
import { resolveModelClass } from '../src/lib/eval-harness/model-class';
import { assertTableIdsInLadder } from '../src/lib/eval-harness/required-controls';
import {
  assertTlsFolder,
  readTlsFile,
  removeTlsFile,
  writeTlsFile,
} from '../src/lib/tls-files';
import {
  type CodeOf,
  attemptsSchema,
  mergePasses,
  passPrompt,
  passTargets,
  slugFor,
  wrapAnswer,
} from '../src/lib/eval-harness/model-pass';
import { readProjectFiles } from '../src/lib/eval-harness/project-files';
import { renderReport } from '../src/lib/eval-harness/report';
import {
  OUTPUT_DIR,
  readLatestGraph,
  runHarness,
  writeOutput,
} from '../src/lib/eval-harness/run-harness';
import { readIfPresent } from '../src/lib/eval-harness/sources';
import { type StackLanguage, stackLine } from '../src/lib/stack/stack';
import {
  solutionsOf,
  TOUCHPOINT_DROP_ORDER,
  touchpointView,
} from '../src/lib/eval-harness/views';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The npm package (this file is in its `dist`), or the clone. */
const stackRoot = await access(path.resolve(here, '..', LADDER_REPO_PATH)).then(
  () => path.resolve(here, '..'),
  () => path.resolve(here, '../../..')
);
const USAGE =
  'usage: eval-harness inventory|run|summary|show <place>|pass-prompt <place>|pass-wrap <place>|merge [--root <dir>] [--model-class small|mid|large] [--ladder <path>] [--now <iso datetime>] [--max-bytes <n>]';
/** How a message names `.ai/control-ladder.json`. */
const LADDER_LABEL = 'the list of checks (--ladder)';
const COMMANDS = [
  'inventory',
  'run',
  'summary',
  'show',
  'pass-prompt',
  'pass-wrap',
  'merge',
] as const;

type Kinds = Parameters<typeof renderReport>[0]['kinds'];

/** An expected failure: the message on stderr, then exit `code`. */
function fail(code: 1 | 2 | 3 | 4 | 41, message: string): never {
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
    const [name, ...rest] = positionals;
    const command = COMMANDS.find((c) => c === name);
    const arity = ['show', 'pass-prompt', 'pass-wrap'].includes(name) ? 1 : 0;
    if (command && rest.length === arity)
      return { command, values, touchpointId: rest[0] };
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
    fail(2, `${LADDER_LABEL}: ${error.message}`)
  );
  if (!ladder.rungs.some((rung) => rung.status === 'active')) {
    fail(
      3,
      `${file}: no check in this list is switched on, so there is nothing to look for. The owner switches them on: see docs/control-ladder.md`
    );
  }
  return ladder;
}

/** The stack on stderr; exit 4 when no code file was read and nothing was
 * found, so an empty report never passes for a clean one. */
function checkStack({
  stack,
  filesRead,
  touchpoints,
}: {
  stack: StackLanguage[];
  filesRead: number;
  touchpoints: readonly unknown[];
}) {
  const line = stackLine(stack);
  process.stderr.write(`stack: ${line}\n`);
  if (touchpoints.length || filesRead) return;
  fail(
    4,
    `eval-harness: no code file was read here (tests are left out): ${line}. A report would look clean while covering nothing.`
  );
}

/** `--max-bytes`: a positive integer. */
function maxBytesOf(text: string): number {
  const parsed = z.coerce.number().int().positive().safeParse(text);
  if (!parsed.success)
    fail(2, `--max-bytes: not a positive integer: ${text}\n${USAGE}`);
  return parsed.data;
}

/** The first ten grouped entries and the ranked gaps of the latest
 * `graph.json`. `couldNotSee`, then `checks`, are dropped before any gap, the
 * lowest priority first, and `top` goes last; `sources` (with not-run
 * statuses), `notChecked` and the counts always stay. */
async function summary(root: string, maxBytes: number) {
  const graph = await readLatestGraph(root).catch((error: Error) =>
    fail(2, error.message)
  );
  const ranked = rankedEntries(graph);
  const value = {
    generatedAt: graph.generatedAt,
    mode: graph.mode,
    sources: graph.sources.map((s) => ({ id: s.id, status: s.status })),
    ...(graph.mode === 'full'
      ? { modelChecks: passTargets(graph).map((t) => t.touchpointId) }
      : {}),
    // Files that use AI where no rule reads it: no gaps there is no all-clear.
    notChecked: {
      files: graph.unreadAi.length,
      first: graph.unreadAi.slice(0, 3),
    },
    gapCount: graph.gaps.length,
    entryCount: ranked.length,
    top: topEntries(graph).map(entryView),
    // Gaps that are not in an entry: the report lists them by file.
    evalsToAdd:
      graph.gaps.length - ranked.reduce((n, e) => n + e.gaps.length, 0),
    gaps: graph.gaps,
    checks: graph.checks,
    couldNotSee: graph.couldNotSee,
  };
  printCapped({
    value,
    maxBytes,
    dropOrder: ['couldNotSee', 'checks', 'gaps', 'top'],
  });
}

/** What the code to build for these places takes from the project. */
const projectOf = (root: string, places: readonly { file: string }[]) =>
  readProjectFiles({ root, files: places.map((p) => p.file) });

/** One touchpoint with its gaps, controls, checks, linked nodes and the code to
 * build for each missing check. */
async function show({
  root,
  id,
  maxBytes,
}: {
  root: string;
  id: string;
  maxBytes: number;
}) {
  const graph = await readLatestGraph(root).catch((error: Error) =>
    fail(2, error.message)
  );
  const view = touchpointView(graph, id);
  if (!view) return fail(2, `show: no place ${id} in the latest graph.json`);
  const project = await projectOf(root, [view.touchpoint]);
  printCapped({
    value: { ...view, solutions: solutionsOf({ graph, id, project }) },
    maxBytes,
    dropOrder: TOUCHPOINT_DROP_ORDER,
  });
}

/** A refused or failed write under `.tls` is an environment error: exit 2
 * with the command's name, not a stack trace (exit 1 means a pass failed). */
const orExit2 = <T>(command: string, work: Promise<T>): Promise<T> =>
  work.catch((error: Error) => fail(2, `${command}: ${error.message}`));

/** Writes `file`, an absolute path under `<root>/.tls`, through the shared
 * writer, which never follows a link in the project and makes
 * `.tls/.gitignore` when it is missing. */
const writeUnderTls = (root: string, file: string, data: string) =>
  writeTlsFile({
    root,
    file: path.relative(path.join(root, '.tls'), file),
    data,
  });

/** The latest graph's `passes/` folder (full mode only). Exit 2 when it, or
 * a folder above it in `.tls`, is a link or a file: nothing is read or
 * deleted through one. */
async function passesOf(root: string, command: string, mode: string) {
  if (mode !== 'full') fail(2, `${command}: full mode only (mode: ${mode})`);
  const graph = await readLatestGraph(root).catch((error: Error) =>
    fail(2, error.message)
  );
  const date = graph.generatedAt.slice(0, 10);
  const dir = path.join(root, OUTPUT_DIR, date, 'passes');
  await assertTlsFolder({ root, dir }).catch((error: Error) =>
    fail(2, `${command}: ${error.message}`)
  );
  return { graph, dir };
}

/** The text of a place's file, or why a model may not see it. */
async function codeOfFile(root: string, file: string) {
  const sensitive = sensitiveReason(file);
  if (sensitive) return { withheld: sensitive };
  const full = path.join(await realpath(root), file);
  const real = await realpath(full).catch(() => null);
  if (real === null)
    return { withheld: 'the file is gone, so run eval-harness again' };
  if (real !== full) return { withheld: 'it is a link, or in a linked folder' };
  if (await gitIgnores({ root, file })) return { withheld: 'git ignores it' };
  const text = await readIfPresent(root, file);
  return text === null ? { withheld: 'the file is gone' } : { text };
}

/** The code each pass prompt may show. */
async function passCode(root: string, graph: GraphFile): Promise<CodeOf> {
  const places = new Map(graph.touchpoints.map((t) => [t.id, t.file]));
  return new Map(
    await Promise.all(
      passTargets(graph).map(
        async ({ touchpointId: id }) =>
          [id, await codeOfFile(root, places.get(id)!)] as const
      )
    )
  );
}

/** Deletes `<dir>/<name>`, a file in the checked `passes/` folder. */
const removePass = (root: string, dir: string, name: string) =>
  removeTlsFile({
    root,
    file: path.relative(path.join(root, '.tls'), path.join(dir, name)),
  });

/** Writes the exact prompt for one of the first places and prints its path. */
async function writePassPrompt(root: string, id: string, mode: string) {
  const { graph, dir } = await passesOf(root, 'pass-prompt', mode);
  const code = await orExit2('pass-prompt', passCode(root, graph));
  let text = '';
  try {
    text = passPrompt({ graph, touchpointId: id, code });
  } catch (error) {
    fail(2, `pass-prompt: ${(error as Error).message}`);
  }
  const file = await orExit2(
    'pass-prompt',
    writeUnderTls(root, path.join(dir, `${slugFor(id)}.prompt.txt`), text)
  );
  process.stdout.write(`prompt: ${file}\n`);
}

/** `<slug>.answer.txt` (the model's raw answer) → `<slug>.json`. */
async function writePassWrap(root: string, id: string, mode: string) {
  const { graph, dir } = await passesOf(root, 'pass-wrap', mode);
  const answerFile = path.join(dir, `${slugFor(id)}.answer.txt`);
  const answer = await orExit2('pass-wrap', readPass(root, answerFile));
  if (answer === undefined) fail(2, `pass-wrap: no answer file ${answerFile}`);
  const code = await orExit2('pass-wrap', passCode(root, graph));
  let text = '';
  try {
    text = wrapAnswer({ graph, touchpointId: id, answer, code });
  } catch (error) {
    fail(2, `pass-wrap: ${(error as Error).message}`);
  }
  const file = await orExit2(
    'pass-wrap',
    writeUnderTls(root, path.join(dir, `${slugFor(id)}.json`), text)
  );
  process.stdout.write(`pass: ${file}\n`);
}

/** The text of `file`, an absolute path in the checked `passes/` folder, or
 * `undefined` when it does not exist; refused unless it is a plain file. */
const readPass = (root: string, file: string) =>
  readTlsFile({ root, file: path.relative(path.join(root, '.tls'), file) });

/** Validates the pass files with the one-retry rule; on success rewrites
 * `report.md` with the merged passes. Exit 1 while a pass is failing. */
async function mergeCommand(root: string, mode: string, kinds: Kinds) {
  const { graph, dir } = await passesOf(root, 'merge', mode);
  const all = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [] as string[];
    throw error;
  });
  const names = all
    .filter((n) => n.endsWith('.json') && n !== 'attempts.json')
    .sort();
  if (!names.length) fail(2, `merge: no pass files in ${dir}`);
  const attemptsFile = path.join(dir, 'attempts.json');
  let saved: unknown = {};
  try {
    saved = JSON.parse(
      (await orExit2('merge', readPass(root, attemptsFile))) ?? '{}'
    );
  } catch {
    fail(2, `merge: invalid ${attemptsFile}: not JSON`);
  }
  const attempts = attemptsSchema.safeParse(saved);
  if (!attempts.success) fail(2, `merge: invalid ${attemptsFile}`);
  const files = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const text = await orExit2('merge', readPass(root, file));
    if (text === undefined)
      fail(2, `merge: ${file} went away; run merge again`);
    files.push({ name, text });
  }
  const code = await orExit2('merge', passCode(root, graph));
  const r = mergePasses({ graph, code, files, attempts: attempts.data });
  for (const name of [...r.refused, ...r.old])
    await orExit2('merge', removePass(root, dir, name));
  const attemptsText = `${JSON.stringify(r.attempts, null, 2)}\n`;
  if (r.failed.length)
    await orExit2('merge', writeUnderTls(root, attemptsFile, attemptsText));
  else await orExit2('merge', removePass(root, dir, 'attempts.json'));
  const counts = `merged ${r.merged.length}, failed ${r.failed.length}, refused twice ${r.refused.length}, from an earlier run ${r.old.length}`;
  process.stdout.write(`passes: ${counts}\n`);
  for (const f of r.failed)
    process.stderr.write(`${f.file}: ${f.errors.join('; ')}\n`);
  if (r.failed.length)
    fail(1, 'merge: fix each failing file once, then run merge again');
  const project = await projectOf(root, graph.touchpoints);
  const text = renderReport({ graph, kinds, passes: r, project });
  const now = new Date(graph.generatedAt);
  const file = await orExit2(
    'merge',
    writeOutput({ root, now, name: 'report.md', text })
  );
  process.stdout.write(`report: ${file}\n`);
}

/** Prints capped JSON; exits 41 when the fixed fields alone exceed the cap. */
function printCapped(input: Parameters<typeof capJson>[0]) {
  try {
    process.stdout.write(`${capJson(input)}\n`);
  } catch (error) {
    if (error instanceof CapExceeded) fail(41, error.message);
    throw error;
  }
}

const { command, values, touchpointId } = parseOptions(process.argv.slice(2));
const root = path.resolve(values.root);
if (!(await stat(root).catch(() => null))?.isDirectory())
  fail(2, `--root: no folder at ${root}`);
const mode = await resolveMode(values['model-class']);
process.stderr.write(`mode: ${mode}\n`);
const ladder = await checkLadder(values.ladder);
const kinds: Kinds = new Map(ladder.rungs.map((r) => [r.id, r.kind]));
if (command === 'inventory') {
  const inventory = await buildInventory({ root, mode });
  checkStack(inventory);
  process.stdout.write(`${JSON.stringify(inventory, null, 2)}\n`);
} else if (command === 'summary') {
  await summary(root, maxBytesOf(values['max-bytes']));
} else if (command === 'pass-wrap') {
  if (touchpointId === undefined) fail(2, USAGE);
  await writePassWrap(root, touchpointId, mode);
} else if (command === 'merge') {
  await mergeCommand(root, mode, kinds);
} else if (command === 'pass-prompt') {
  if (touchpointId === undefined) fail(2, USAGE);
  await writePassPrompt(root, touchpointId, mode);
} else if (command === 'show') {
  if (touchpointId === undefined) fail(2, USAGE);
  const maxBytes = maxBytesOf(values['max-bytes']);
  await show({ root, id: touchpointId, maxBytes });
} else {
  const now = runDate(values.now);
  try {
    assertTableIdsInLadder(ladder);
  } catch (error) {
    fail(2, `${LADDER_LABEL}: ${(error as Error).message}`);
  }
  // Before the scan, which reads `.tls/output`: a `.tls` that is a link or a
  // file stops here with one line.
  const out = path.join(root, OUTPUT_DIR);
  await orExit2('run', assertTlsFolder({ root, dir: out }));
  const graph = await runHarness({ root, mode, ladder, now });
  checkStack(graph);
  const project = await projectOf(root, graph.touchpoints);
  const outputs = [
    ['graph', 'graph.json', `${JSON.stringify(graph, null, 2)}\n`],
    ['report', 'report.md', renderReport({ graph, kinds, project })],
  ] as const;
  for (const [label, name, text] of outputs) {
    const file = await orExit2('run', writeOutput({ root, now, name, text }));
    process.stdout.write(`${label}: ${file}\n`);
  }
}
