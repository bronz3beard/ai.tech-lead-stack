/**
 * Ordinary code, and the verdicts that are right for it. In the text files a
 * line `=== <requirement> <file>` begins a small repository; after it, `---
 * <file>` begins a file. Each `>>> <verdicts>: <name>` is a sample in it: what
 * stands in the place of `@@`, and files of its own.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { type Files, verdictOf } from './fixtures/graph-of';

const FOLDER = path.join(__dirname, 'fixtures/ordinary-code');

/** The text before the first file, and the files. */
function partsOf(text: string): { body: string; files: Files } {
  const [body, ...files] = `\n${text}`.split(/\n--- /);
  return {
    body: body.trim(),
    files: Object.fromEntries(
      files.map((f) => {
        const end = f.indexOf('\n');
        return [f.slice(0, end), `${f.slice(end + 1).trimEnd()}\n`];
      })
    ),
  };
}

const samplesOf = (text: string) =>
  text
    .split(/^=== /m)
    .slice(1)
    .flatMap((repository) => {
      const [frame, ...samples] = repository.split(/^>>> /m);
      const { body: head, files: shared } = partsOf(frame);
      const [requirement, file] = head.split(' ');
      return samples.map((sample) => {
        const { body: first, files: own } = partsOf(sample);
        const [title, ...lines] = first.split('\n');
        const [, expected, name] = /^(\S+): (.*)$/.exec(title) ?? [];
        const files = Object.fromEntries(
          Object.entries(shared).map(([at, given]) => [
            at,
            given.replace(/^( *)(.*)@@/m, (_, indent: string, before: string) =>
              [indent, before, lines.join(`\n${indent}`)].join('')
            ),
          ])
        );
        return {
          name,
          expected,
          requirement,
          file,
          files: { ...files, ...own },
        };
      });
    });

describe.each(readdirSync(FOLDER))('%s', (name) => {
  const samples = samplesOf(readFileSync(path.join(FOLDER, name), 'utf8'));
  it.each(samples)(
    '$requirement $expected: $name',
    async ({ files, file, requirement, expected }) => {
      const verdict = await verdictOf(files, file, requirement);
      expect(expected.split('|')).toContain(verdict);
    }
  );
});
