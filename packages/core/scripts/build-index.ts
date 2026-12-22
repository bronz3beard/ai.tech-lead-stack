#!/usr/bin/env node
/**
 * Builds or refreshes the local code index (`.tls-index/`) for a project:
 * `tsx scripts/build-index.ts [folder]`. A folder argument (named "from
 * argument") is used as it is, like the MCP client's root, never widened to
 * its git top-level.
 * Without one it uses the same rule as the MCP tools, minus the client root
 * a script does not have: INIT_CWD (as it is), then the nearest project
 * above the working directory, then the working directory (both widened to
 * their git top-level). See resolveProject. The repo_map and
 * code_search tools build the index on demand, so this is only a way to
 * prebuild it (or to see per-file progress). All logic lives in
 * src/lib/code-index/, shared with the MCP handlers.
 */
import {
  ensureRepoMap,
  requestBuild,
  selectFiles,
} from '../src/lib/code-index/code-index';
import { resolveProject } from '../src/lib/code-index/project';
import { FileSystemService } from '../src/lib/skills/fs-service';

async function run() {
  const arg = process.argv[2];
  const project = await resolveProject({
    argument: arg,
    clientRoots: async () => [],
    ancestorProject: () =>
      new FileSystemService(process.cwd()).findProjectRoot(process.cwd()),
    requireGit: true,
  });
  const root = project.root;
  console.log(`[Index] Indexing ${root} (from ${project.source})...`);
  const map = await ensureRepoMap(root);
  console.log(
    `[Index] Repo map: ${map.files.length} files with symbols, ${map.reread} read again.`
  );
  if (map.note) console.log(`[Index] ${map.note}`);
  const ticket = requestBuild({
    selection: await selectFiles(root),
    log: (line) => console.log(`[Index] ${line}`),
  });
  const outcome = await ticket.done;
  if (outcome.kind === 'held-elsewhere') {
    throw new Error(
      `another process (pid ${outcome.pid ?? 'unknown'}) holds ${outcome.lockFile}; wait for its build to finish and run this again.`
    );
  }
  if (outcome.kind === 'failed') throw new Error(outcome.message);
  console.log(
    `[Index] Done. Embedded ${outcome.embedded} and skipped ${outcome.skipped} of ${ticket.progress.total} changed files.`
  );
}

run().catch((e: Error) => {
  console.error(`[Index] ${e.message}`);
  process.exit(1);
});
