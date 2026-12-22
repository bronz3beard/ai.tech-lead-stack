/** `validate-findings <findings.json> [...]`, run by `scripts/validate-findings.sh`.
 * Exit 0 all valid, 1 a file is invalid, 2 no arguments. Imports only node:fs,
 * node:path, the schema and the output folder's name: no model, network or
 * child process. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { findingsFileSchema } from '../src/lib/findings/audit-finding-schema';
import { TLS_OUTPUT } from '../src/lib/tls-output';

/** `.tls/output/<skill>/<date>/findings.json` names the skill that wrote it. */
const LOCATION = new RegExp(
  `(?:^|/)${TLS_OUTPUT.replaceAll('.', '\\.')}/([^/]+)/\\d{4}-\\d{2}-\\d{2}/findings\\.json$`
);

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
  const { source, findings } = parsed.data;
  const skill = LOCATION.exec(file.split(path.sep).join('/'))?.[1];
  if (skill && skill !== source) {
    return [`source ${source} is not the directory's ${skill}`];
  }
  return findings.length;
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
