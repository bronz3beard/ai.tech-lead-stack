/**
 * One eval-harness run on a target repo (plan E2h): inventory, repo meta,
 * controls, the producers' outputs, then the graph, written to
 * `<root>/.tls/output/eval-harness/<date>/graph.json` through a temp file and a
 * rename. Async reads and writes only; no model, network or child process.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { TLS_OUTPUT } from '../tls-output';
import { parseSource } from './ast';
import { collectControls } from './collect-controls';
import { buildGraph } from './graph';
import { RETRO_SOURCE } from './graph-joins';
import { type GraphFile, graphFileSchema } from './graph-schema';
import { buildInventory } from './inventory';
import type { InventoryFile } from './inventory-schema';
import { readRepoMeta } from './repo-meta';
import { assertTableIdsInLadder, type LadderRungs } from './required-controls';
import { ENTRIES_DIR, readRetroEntries } from './retro-entries';
import {
  readAiImpact,
  readFindingsSources,
  type SourceStatus,
} from './sources';
import { walk } from './walk';

export const OUTPUT_DIR = `${TLS_OUTPUT}/eval-harness`;

export async function runHarness({
  root,
  mode,
  ladder,
  now,
}: {
  root: string;
  mode: InventoryFile['mode'];
  ladder: LadderRungs & { reviewedAt: string };
  now: Date;
}): Promise<GraphFile> {
  assertTableIdsInLadder(ladder);
  const inventory = await buildInventory({ root, mode });
  const { code, tests, manifests } = await walk(root);
  const unread: string[] = [];
  const parsed = await Promise.all(
    [...code, ...tests].map(async (f) => {
      try {
        const text = await readFile(path.join(root, f), 'utf8');
        return [[f, parseSource({ path: f, text })] as const];
      } catch (error) {
        unread.push(
          `${f}: not read (${(error as NodeJS.ErrnoException).code})`
        );
        return [];
      }
    })
  );
  const meta = await readRepoMeta({ root, manifestFiles: manifests });
  const found = collectControls({
    touchpoints: inventory.touchpoints,
    sources: new Map(parsed.flat()),
    tests,
    meta,
  });
  const findings = await readFindingsSources(root);
  const aiImpact = await readAiImpact(root);
  const retro = await readRetroEntries(root);
  const retroSource: SourceStatus = {
    id: RETRO_SOURCE,
    status: retro.status,
    file: retro.status === 'not-enabled' ? null : ENTRIES_DIR,
    command: null,
    errors: retro.errors.map((e) => `${e.file}: ${e.errors[0] ?? 'invalid'}`),
  };
  return buildGraph({
    generatedAt: now.toISOString(),
    inventory,
    ladder,
    ...found,
    sources: [...findings.sources, aiImpact.source, retroSource],
    findings: findings.findings,
    aiImpact: aiImpact.summary,
    retroEntries: retro.entries,
    problems: [...unread.sort(), ...meta.problems],
  });
}

/** Creates `<root>/.tls/.gitignore` holding `*` when it is missing; an
 * existing one is kept as it is. */
async function ensureTlsIgnore(root: string): Promise<void> {
  await mkdir(path.join(root, '.tls'), { recursive: true });
  await writeFile(path.join(root, '.tls', '.gitignore'), '*\n', {
    flag: 'wx',
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
}

/** Writes one output file for the run's UTC date; returns its absolute path. */
export async function writeOutput({
  root,
  now,
  name,
  text,
}: {
  root: string;
  now: Date;
  name: string;
  text: string;
}): Promise<string> {
  const dir = path.join(root, OUTPUT_DIR, now.toISOString().slice(0, 10));
  await ensureTlsIgnore(root);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, text);
  await rename(temp, file);
  return file;
}

/** The newest dated `graph.json` under the output folder, schema-checked; a
 * dated folder without one (an interrupted run) is skipped. */
export async function readLatestGraph(root: string): Promise<GraphFile> {
  const dir = path.join(root, OUTPUT_DIR);
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const dates = names.filter((n) => z.iso.date().safeParse(n).success);
  for (const date of dates.sort().reverse()) {
    const file = path.join(dir, date, 'graph.json');
    const text = await readFile(file, 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined;
        throw error;
      }
    );
    if (text !== undefined) return graphFileSchema.parse(JSON.parse(text));
  }
  throw new Error(
    `no graph.json under ${OUTPUT_DIR}; run \`eval-harness run\` first`
  );
}
