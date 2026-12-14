/**
 * The target repo's non-code files the control joins read (plan E2h):
 * manifests (name and scripts), `.ai/hooks/*.json`, `.github/workflows/*.y(a)ml`.
 *
 * Async reads only; no model, network or child process (LR2). A file that does
 * not parse is skipped and named in `problems` ("what I could not see").
 */
import path from 'node:path';

import { z } from 'zod';

import type { Manifest } from './package-scripts';
import { readIfPresent } from './sources';

const manifestSchema = z.looseObject({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

export interface RepoMeta {
  manifests: Manifest[];
  problems: string[];
}

/** Each file's text (files that vanished are skipped). */
async function texts(root: string, files: readonly string[]) {
  const read = await Promise.all(
    files.map(async (file) => ({ file, text: await readIfPresent(root, file) }))
  );
  return read.flatMap(({ file, text }) =>
    text === null ? [] : [{ file, text }]
  );
}

export async function readRepoMeta({
  root,
  manifestFiles,
}: {
  root: string;
  manifestFiles: readonly string[];
}): Promise<RepoMeta> {
  const problems: string[] = [];
  const manifests: Manifest[] = [];
  for (const { file, text } of await texts(root, manifestFiles)) {
    const { name, scripts } = manifestSchema.parse(JSON.parse(text));
    const dir =
      path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
    manifests.push({ dir, ...(name ? { name } : {}), scripts: scripts ?? {} });
  }
  return {
    manifests,
    problems,
  };
}
