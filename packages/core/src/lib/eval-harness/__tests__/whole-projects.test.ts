/**
 * Small projects, and what is said about the one AI call in each. In the text
 * files a line `=== <file of the call>` begins a project; after it, `--- <file>`
 * begins a file. Each `>>> <what is said>: <name>` is a variant of that project
 * with the files that follow.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';

const FOLDER = path.join(__dirname, 'fixtures/whole-projects');

const SAID: Record<string, Record<string, string>> = {
  tick: { 'CL-TEST': 'present', 'CL-GATE': 'present' },
  'no tick': { 'CL-TEST': 'not listed', 'CL-GATE': 'unknown' },
  'test tick': { 'CL-TEST': 'present' },
  'test, no gate': { 'CL-TEST': 'present', 'CL-GATE': 'unknown' },
  'no test tick': { 'CL-TEST': 'not listed' },
  gap: { 'CL-TEST': 'not listed', 'CL-GATE': 'gap' },
  'eval tick': { 'CL-EVAL': 'present' },
  'no eval tick': { 'CL-EVAL': 'unknown' },
  'eval gap': { 'CL-EVAL': 'gap' },
};

/** The first line, and the files after it. */
function partsOf(text: string): [string, Files] {
  const [first, ...files] = text.split(/^--- /m);
  return [
    first.trim(),
    Object.fromEntries(
      files.map((f): [string, string] => {
        const end = f.indexOf('\n');
        return [f.slice(0, end), f.slice(end + 1)];
      })
    ),
  ];
}
const variantsOf = (text: string) =>
  text
    .split(/^=== /m)
    .slice(1)
    .flatMap((project) => {
      const [frame, ...variants] = project.split(/^>>> /m);
      const [file, shared] = partsOf(frame);
      return variants.map((variant) => {
        const [title, own] = partsOf(variant);
        const [said, ...name] = title.split(': ');
        return {
          file,
          said,
          name: name.join(': '),
          files: { ...shared, ...own },
        };
      });
    });

describe.each(readdirSync(FOLDER))('%s', (text) => {
  const variants = variantsOf(readFileSync(path.join(FOLDER, text), 'utf8'));
  it.each(variants)('$said: $name', async ({ file, said, files }) => {
    const got: Record<string, string> = {};
    for (const requirement of Object.keys(SAID[said])) {
      const state = await stateOf(files, file, requirement);
      got[requirement] = state.replace(/^unknown .*/, 'unknown');
    }
    expect(got).toEqual(SAID[said]);
  });
});
