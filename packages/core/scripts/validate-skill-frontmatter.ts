/**
 * Validates skill files against the frontmatter contract
 * (`src/lib/skills/frontmatter-schema.ts`) and prints one GitHub Actions
 * `::error` annotation per problem. Run by `scripts/validate-skills.sh`.
 *
 * Usage: tsx validate-skill-frontmatter.ts <file.md> [file.md ...]
 */
import * as fs from 'fs';

import { frontmatterSchema } from '../src/lib/skills/frontmatter-schema';
import { parseFrontmatter } from '../src/lib/skills/safe-matter';

/** Returns the problems in one skill file; empty when it is valid. */
function problemsIn(file: string): string[] {
  const content = fs.readFileSync(file, 'utf8');
  if (!content.trimStart().startsWith('---')) {
    return ['Missing YAML frontmatter start marker (---)'];
  }
  let data: unknown;
  try {
    data = parseFrontmatter(content).data;
  } catch (e) {
    return [`Frontmatter does not parse: ${(e as Error).message}`];
  }
  const result = frontmatterSchema.safeParse(data);
  if (result.success) return [];
  return result.error.issues.map((issue) =>
    issue.path.length
      ? `${issue.path.join('.')}: ${issue.message}`
      : issue.message
  );
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: validate-skill-frontmatter.ts <file.md> [file.md ...]');
  process.exit(2);
}

let failed = false;
for (const file of files) {
  console.log(`🔍 Checking skill file: ${file}...`);
  for (const problem of problemsIn(file)) {
    failed = true;
    console.log(`::error file=${file}::${problem}`);
    console.log(`Error: ${problem} in ${file}`);
  }
}
process.exit(failed ? 1 : 0);
