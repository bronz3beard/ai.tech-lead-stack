/**
 * Retro validator (retro plan R5b, LR5), run by `scripts/retro-validate.sh` in the caller's cwd.
 *   pass <file>   one model pass (CategoryPass): exit 0 valid, 1 invalid (one ::error per issue),
 *                 3 refused (the file is not under .dev-team, is reached through a symlink, or git
 *                 does not ignore it); any other use exits 2.
 *   assemble <digest.json> [pass…] -o <out>   (R5c) the proposals file from the items of the
 *                 passes (full mode; none or all empty → the digest candidates; script-only takes
 *                 no passes, exit 2) in a fixed order (see rank); the first 5, renumbered RP-01…;
 *                 exit 1 for an invalid pass or one from another run, 3 when <out>, the digest
 *                 or a pass is refused as above.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { safeRetroPath } from '../src/lib/retro/ignored-path';
import {
  CategoryPassSchema,
  ProposalItemSchema,
  ProposalsFileSchema,
  RETRO_CATEGORIES,
  type ProposalItem,
} from '../src/lib/retro/proposal-schema';

const USAGE =
  'Usage: retro-validate pass <file> | assemble <digest.json> [pass…] -o <out>';
const REFUSED = {
  escapes:
    'retro files live under .dev-team/ and are never reached through a symlink',
  'not-ignored': 'git does not ignore this file; add .dev-team/ to .gitignore',
};
/** The digest fields assemble reads (retro plan §1.1); the others are ignored. */
const DigestSchema = ProposalsFileSchema.pick({
  schemaVersion: true,
  runId: true,
  runKind: true,
  mode: true,
})
  .extend({ candidates: z.array(ProposalItemSchema) })
  .loose();

const usage = () => {
  console.error(USAGE);
  return 2;
};

/** Prints why, and returns true, when retro may not read or write `file`. */
async function refused(file: string): Promise<boolean> {
  const where = await safeRetroPath(file);
  if (where !== 'escapes' && where !== 'not-ignored') return false;
  console.error(`::error file=${file}::${REFUSED[where]}`);
  return true;
}

/** The parsed file, or undefined after one ::error per problem. */
async function readValid<T>(
  file: string,
  schema: z.ZodType<T>
): Promise<T | undefined> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    console.error(`::error file=${file}::${(error as Error).message}`);
    return undefined;
  }
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const at = issue.path.join('.') || '(file)';
    console.error(`::error file=${file}::${at}: ${issue.message}`);
  }
  return undefined;
}

async function pass(file: string): Promise<number> {
  if (await refused(file)) return 3;
  const result = await readValid(file, CategoryPassSchema);
  if (!result) return 1;
  console.log(`pass valid: ${result.category}, ${result.items.length} items`);
  return 0;
}

/** Mechanical before judgement, then the category order of retro plan §1.1. */
const rank = (item: ProposalItem) =>
  (item.classification === 'mechanical' ? 0 : RETRO_CATEGORIES.length) +
  RETRO_CATEGORIES.indexOf(item.category);

async function assemble(args: string[]): Promise<number> {
  const o = args.indexOf('-o');
  const out = o === -1 ? undefined : args[o + 1];
  const rest = o === -1 ? args : [...args.slice(0, o), ...args.slice(o + 2)];
  const [digestFile, ...passFiles] = rest;
  if (!digestFile || !out) return usage();
  if ((await refused(out)) || (await refused(digestFile))) return 3;
  const digest = await readValid(digestFile, DigestSchema);
  if (!digest) return 1;
  if (digest.mode === 'script-only' && passFiles.length > 0) {
    console.error(
      '::error::script-only mode (small model class): assemble takes no pass files'
    );
    return 2;
  }
  const passed: ProposalItem[] = [];
  for (const file of passFiles) {
    if (await refused(file)) return 3;
    const pass = await readValid(file, CategoryPassSchema);
    if (!pass) return 1;
    if (pass.runId !== digest.runId) {
      console.error(
        `::error file=${file}::runId ${pass.runId} is not the digest's ${digest.runId}`
      );
      return 1;
    }
    passed.push(...pass.items);
  }
  const pool = passed.length > 0 ? passed : digest.candidates;
  const sorted = [...pool].sort((a, b) => rank(a) - rank(b)); // stable: ties keep input order
  const items = sorted.slice(0, 5).map((item, i) => ({
    ...item,
    id: `RP-${String(i + 1).padStart(2, '0')}`,
  }));
  const { runId, runKind, mode } = digest;
  const proposals = ProposalsFileSchema.parse({
    schemaVersion: 1,
    runId,
    runKind,
    mode,
    items,
  });
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(proposals, null, 2)}\n`);
  const dropped = pool.length - items.length;
  console.log(`proposals: ${items.length} items (${dropped} dropped)`);
  return 0;
}

async function main([command, ...args]: string[]): Promise<number> {
  if (command === 'pass' && args.length === 1) return pass(args[0]);
  if (command === 'assemble') return assemble(args);
  return usage();
}

main(process.argv.slice(2)).then((code) => process.exit(code));
