/**
 * Why a test or an eval is no proof, beside its file.
 *
 * @jest-environment node
 */
import { type Files, graphOf } from './fixtures/graph-of';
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
      'it only looks whether there is an answer',
      evalWith("expect(await ask('2 + 2?')).toBeTruthy();"),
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
      `unknown ${TEST}: it may end before the model is asked`,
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

  it('follows each test once, not once for each call', async () => {
    const times = (n: number, text: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => text(i)).join('\n');
    const code = `import OpenAI from 'openai';
const client = new OpenAI();
export function f0() { return f1(); }
${times(3000, (i) => `function f${i + 1}() { return f${i + 2}(); }`)}
function f3001() { return 1; }
${times(50, (i) => `export const ask${i} = (input) => client.responses.create({ model: 'gpt-5.5', input });`)}`;
    const files: Files = { ...app, [CALL]: code };
    for (let i = 0; i < 50; i++)
      files[`test/t${i}.test.ts`] = `import { expect, it } from 'vitest';
import { f0 } from '../src/ask';
it('a', () => expect(f0()).toBe(1));`;
    const since = process.threadCpuUsage();
    const { touchpoints } = await graphOf(files);
    const { user, system } = process.threadCpuUsage(since);
    expect(touchpoints).toHaveLength(50);
    expect((user + system) / 1000).toBeLessThan(10_000);
  }, 60_000);
});

describe('the note of a Python eval that is no proof says why', () => {
  const PY = 'svc/core.py';
  const python = {
    'pyproject.toml':
      '[project]\nname = "svc"\ndependencies = ["openai", "pytest"]\n',
    'svc/__init__.py': '',
    [PY]: `from openai import OpenAI
client = OpenAI()
def ask(q: str) -> str:
    return client.responses.create(model="gpt-5.5", input=q).output_text
`,
  };
  it.each<[string, Files, string]>([
    [
      'an eval that only prints',
      {
        'evals/run.py':
          'from svc.core import ask\nfor q in ["2 + 2?", "3 + 3?"]:\n    print(ask(q))\n',
      },
      'unknown evals/run.py: it was not seen to ask the real model and judge its answers',
    ],
    [
      'an eval that only looks whether there is one',
      {
        'evals/run.py':
          'from svc.core import ask\nfor q in ["2 + 2?", "3 + 3?"]:\n    assert ask(q)\n',
      },
      'unknown evals/run.py: it only looks whether there is an answer',
    ],
    [
      'an eval that judges',
      {
        'evals/run.py':
          'from svc.core import ask\nfor q, a in [("2 + 2?", "4"), ("3 + 3?", "6")]:\n    assert a in ask(q)\n',
      },
      'present',
    ],
    [
      'a test that asks the real model',
      {
        'tests/test_core.py':
          'from svc.core import ask\ndef test_ask():\n    assert "4" in ask("2 + 2?")\n',
      },
      'unknown tests/test_core.py: it may ask the real model, but is perhaps no eval',
    ],
  ])('%s', async (_, files, said) => {
    expect(await stateOf({ ...python, ...files }, PY, 'CL-EVAL')).toBe(said);
  });
});
