// A skill is one procedure: "Step 2" or "Phase 1" must name one heading only,
// or an instruction such as "do not proceed to Step 2" can be read two ways.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles, root } from '../lib/text-guard.mjs';

test('no skill numbers two headings alike', () => {
  const problems = [];
  for (const file of repoFiles([
    '.ai/skills',
    '.ai/pm-skills',
    '.ai/hr-skills',
  ])) {
    const prose = fs
      .readFileSync(path.join(root, file), 'utf8')
      .replace(/^```[\s\S]*?^```/gm, '');
    const seen = new Set();
    for (const [, label] of prose.matchAll(
      /^#+ ((?:Step|Phase) [\w.]+?)[:.]? /gm
    )) {
      if (seen.has(label))
        problems.push(`skill-steps: ${file} has two headings "${label}"`);
      seen.add(label);
    }
  }
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
