/**
 * Why a test or an eval is no proof, beside its file.
 *
 * @jest-environment node
 */
import type { Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';

const CALL = 'src/ask.ts';
const app: Files = {
  'package.json': `{
  "scripts": { "test": "vitest run", "eval": "vitest run evals" },
  "dependencies": { "openai": "^6.0.0" }
}`,
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  a:\n    steps:\n      - run: npm test\n',
  'src/server.ts': `import http from 'node:http';
import { ask } from './ask';
http.createServer(async (_req, res) => res.end(await ask('a'))).listen(3000);
`,
  [CALL]: `import OpenAI from 'openai';
const client = new OpenAI();
export async function ask(input: string) {
  if (!input.trim()) return '';
  return (await client.responses.create({ model: 'gpt-5.5', input })).output_text;
}
`,
};
const EVAL = 'evals/ask.test.ts';
const evalWith = (code: string, before = '') => ({
  [EVAL]: `import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { ask } from '../src/ask';
${before}
it('answers', async () => {
  ${code}
});
`,
});
const CHECKED = "expect(await ask('2 + 2?')).toContain('4');";

describe('the note of an eval that is no proof says why', () => {
  it.each<[string, Files, string]>([
    [
      'it only shows or keeps its answers',
      evalWith("console.log(await ask('2 + 2?'));"),
      'unknown',
    ],
    [
      'it has no cases, or their file was not found',
      evalWith(
        "for (const c of JSON.parse(readFileSync('evals/cases.json', 'utf8'))) expect(await ask(c.q)).toBe(c.a);"
      ),
      'unknown',
    ],
    [
      'its model is faked',
      evalWith(CHECKED, "vi.mock('openai', () => ({ default: class {} }));"),
      'unknown',
    ],
    ['', evalWith(CHECKED), 'present'],
  ])('%s', async (reason, files, state) => {
    const said = reason ? `${state} ${EVAL}: ${reason}` : state;
    expect(await stateOf({ ...app, ...files }, CALL, 'CL-EVAL')).toBe(said);
  });
});

describe('the note of a test that is no proof says why', () => {
  const TEST = 'test/ask.test.ts';
  const testWith = (code: string) => ({
    [TEST]: `import { expect, it } from 'vitest';
import { ask } from '../src/ask';
${code}
`,
  });
  it.each<[string, Files, string]>([
    [
      'only an empty text',
      testWith("it('a', async () => expect(await ask(' ')).toBe(''));"),
      `unknown ${TEST}: it ends before the model is asked`,
    ],
    [
      'it does not ask at all',
      testWith("it('a', () => expect(ask).toBeDefined());"),
      `unknown ${TEST}`,
    ],
    [
      'a loop over nothing',
      testWith(
        "for (const q of []) it('a', async () => expect(await ask(q)).toBe(''));"
      ),
      `unknown ${TEST}`,
    ],
    [
      'a proof in a step that may fail',
      {
        ...testWith("it('a', async () => expect(await ask('a')).toBe('b'));"),
        '.github/workflows/ci.yml':
          'on: pull_request\njobs:\n  a:\n    steps:\n      - run: npm test\n        continue-on-error: true\n',
      },
      `unknown .github/workflows/ci.yml ${TEST}`,
    ],
    [
      'a text',
      testWith("it('a', async () => expect(await ask('a')).toBe('b'));"),
      'present',
    ],
  ])('%s', async (_, files, said) => {
    expect(await stateOf({ ...app, ...files }, CALL, 'CL-GATE')).toBe(said);
  });
});
