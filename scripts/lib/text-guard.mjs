// Shared by the text guards in scripts/__tests__ (skill-text-guards,
// repo-owner-literals, docs-terms). A guard names the files to scan and the
// terms to look for; scripts/__tests__/guard-allowlists.json lists the hits
// that are still allowed, as guard -> file -> term -> reason.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../..', import.meta.url));
const allowlists = JSON.parse(
  fs.readFileSync(
    path.join(root, 'scripts/__tests__/guard-allowlists.json'),
    'utf8'
  )
);

/** Files under `paths` that git tracks or would track, and that exist. */
export function repoFiles(paths) {
  return execFileSync(
    'git',
    ['ls-files', '-co', '--exclude-standard', '-z', '--', ...paths],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
    .split('\0')
    .filter((file) =>
      fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile()
    );
}

/**
 * One line per problem: a hit that is not allowlisted, or an allowlist entry
 * whose file no longer has the term. `terms` maps the name shown in messages
 * (and used in the allowlist) to the string or RegExp searched for.
 */
export function guardProblems({ guard, files, terms }) {
  const allowed = allowlists[guard] ?? {};
  const problems = [];
  const hits = new Set();
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [term, pattern] of Object.entries(terms)) {
      const hit =
        typeof pattern === 'string'
          ? text.includes(pattern)
          : pattern.test(text);
      if (!hit) continue;
      hits.add(`${file}\n${term}`);
      if (!allowed[file]?.[term])
        problems.push(
          `${guard}: ${file} contains "${term}" and is not allowlisted`
        );
    }
  }
  for (const [file, entries] of Object.entries(allowed))
    for (const term of Object.keys(entries))
      if (!hits.has(`${file}\n${term}`))
        problems.push(
          `${guard}: ${file} no longer contains "${term}"; remove its allowlist entry`
        );
  return problems;
}
