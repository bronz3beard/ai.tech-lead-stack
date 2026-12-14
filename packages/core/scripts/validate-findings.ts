/** `validate-findings <findings.json> [...]`: checks audit findings files.
 * Exit 0 all valid, 1 a file is invalid, 2 no arguments. Imports only node:fs
 * and the schema: no model, network or child process. */
import { readFileSync } from 'node:fs';

import { findingsFileSchema } from '../src/lib/findings/audit-finding-schema';

/** The problems in one file, or the number of findings when it is valid. */
function check(file: string): string[] | number {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return [(error as Error).message];
  }
  const parsed = findingsFileSchema.safeParse(data);
  if (!parsed.success) {
    return parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || '(file)'}: ${issue.message}`
    );
  }
  return parsed.data.findings.length;
}

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: validate-findings <findings.json> [...]');
  process.exit(2);
}
let failed = false;
for (const file of files) {
  const result = check(file);
  if (typeof result === 'number') {
    console.log(`findings.json valid: ${result} findings (${file})`);
    continue;
  }
  failed = true;
  for (const problem of result) console.log(`::error file=${file}::${problem}`);
}
process.exitCode = failed ? 1 : 0;
