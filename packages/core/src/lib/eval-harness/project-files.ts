/**
 * What `solutionFor` has to know about the repository: the project files of the
 * languages in question, the code around each call and every `package.json`. A
 * recipe can be asked for long after the scan, so a file that is gone, is too
 * large or cannot be read is left out, and the recipe says in words what
 * depends on it. Async reads only.
 */
import path from 'node:path';

import { sensitiveReason } from '../code-index/sensitive-files';
import { listFiles } from '../stack/scan';
import { mayBeIgnored } from './git-ignored';
import { readsFor } from './language-solutions';
import type { Manifest } from './package-scripts';
import { readCapped } from './read-capped';
import { manifestsOf, sharedManifests } from './repo-meta';

const isManifest = (file: string) =>
  path.posix.basename(file) === 'package.json';

export interface ProjectFiles {
  sources: { file: string; text: string }[];
  /** Not there when the folder cannot be listed: "none" would be a claim. */
  manifests?: Manifest[];
}

/** Those of `files` that may be opened: none with a name for secrets, and none
 * that git ignores. In doubt it stays closed, as when a list cannot be read. */
async function openable(root: string, files: readonly string[]) {
  const isIgnored = await mayBeIgnored(root);
  const open = await sharedManifests({
    root,
    files: files.filter(isManifest),
    isIgnored,
  });
  for (const file of files)
    if (!isManifest(file) && !sensitiveReason(file) && !(await isIgnored(file)))
      open.push(file);
  return open;
}

export async function readProjectFiles({
  root,
  files,
}: {
  root: string;
  /** The files of the calls, repo-relative. Ask once for all calls: each file is
   * then read once. */
  files: readonly string[];
}): Promise<ProjectFiles> {
  const listed = await listFiles(root).catch(() => null);
  if (!listed) return { sources: [] };
  const isRead = readsFor(files);
  const wanted = listed.filter((f) => isManifest(f) || isRead(f));
  const { texts } = await readCapped({
    root,
    files: await openable(root, wanted),
  });
  const { manifests } = await manifestsOf({
    root,
    files: texts.filter((t) => isManifest(t.file)),
  });
  return { sources: texts.filter((t) => !isManifest(t.file)), manifests };
}
