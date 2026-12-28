/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { stateOf } from './fixtures/state-of';

const ROOT = path.join(__dirname, '../../../../../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

/** The skill-loading eval of this repository reads a log that the agent writes,
 * and earlier runs only when it is told to. */
it('the eval of this repository covers its skill', async () => {
  const skill = '.ai/skills/code-review-checklist.md';
  const script = 'scripts/eval-skill-loading.mjs';
  const files = {
    'package.json': JSON.stringify({
      name: 'app',
      scripts: { eval: `node ${script}` },
    }),
    [skill]: read(skill),
    [script]: read(script),
    'scripts/__tests__/fixtures/skill-loading-runs.json': read(
      'scripts/__tests__/fixtures/skill-loading-runs.json'
    ),
  };
  expect(await stateOf(files, skill, 'CL-EVAL')).toBe('present');
});
