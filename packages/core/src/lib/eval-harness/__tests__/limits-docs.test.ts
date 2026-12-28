import fs from 'node:fs';
import path from 'node:path';

import { DETECTOR_LIMITS } from '../report';

/** The rows below a table's head, each cell without the space around it. */
function tableOf(page: string, head: RegExp): string[][] {
  const lines = page.split('\n');
  const start = lines.findIndex((line) => head.test(line)) + 2;
  const end = lines.findIndex((line, i) => i >= start && !line.startsWith('|'));
  return lines.slice(start, end).map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim().replaceAll('\\|', '|'))
  );
}

it('the docs name the same limits as the report', () => {
  const docs = path.resolve(__dirname, '../../../../../../docs');
  const page = fs.readFileSync(
    path.join(docs, 'eval-harness-rules.md'),
    'utf8'
  );
  expect(tableOf(page, /^\| What it looks at +\| Can miss/)).toEqual(
    DETECTOR_LIMITS.map((row) => row.map((cell) => cell.replaceAll('’', "'")))
  );
});
