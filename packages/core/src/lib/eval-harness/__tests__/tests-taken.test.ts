import { type Files, graphOf } from './fixtures/graph-of';

/** What the scan says of the tests and the gate of `src/ask.ts`. */
async function checksOf(files: Files) {
  const graph = await graphOf({
    'src/ask.ts': `import { generateText } from 'ai';
import { openai } from '@ai-sdk/openai';
export const ask = (q: string) => generateText({ model: openai('gpt-4o'), prompt: q, tools: {} });
`,
    '.github/workflows/ci.yml':
      'on: pull_request\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n',
    ...files,
  });
  const [t] = graph.touchpoints.filter((x) => x.file === 'src/ask.ts');
  return {
    hasTest: t.present.includes('CL-TEST'),
    gate: t.present.includes('CL-GATE')
      ? 'met'
      : t.unknown.includes('control:CL-GATE')
        ? 'unknown'
        : 'gap',
  };
}

const run = (test: string, rest: object = {}) =>
  JSON.stringify({ scripts: { test }, ...rest });
const vitest = (settings: string) =>
  `import { configDefaults, defineConfig } from 'vitest/config';\nexport default defineConfig({ test: ${settings} });\n`;
const VITEST = `import { expect, it } from 'vitest';
import { ask } from '../src/ask';
it('asks', async () => expect(await ask('x')).toBeDefined());
`;
const JEST = `import { ask } from '../src/ask';
jest.setTimeout(1000);
it('asks', async () => expect(await ask('x')).toBeDefined());
`;

describe('a test that the settings of its test tool leave out', () => {
  it.each<[string, Files]>([
    [
      'by a pattern of vitest',
      {
        'package.json': run('vitest run'),
        'vitest.config.ts': vitest(
          "{ exclude: [...configDefaults.exclude, '**/*.integration.test.ts'] }"
        ),
        'test/ask.integration.test.ts': VITEST,
      },
    ],
    [
      'by the folder that vitest looks in',
      {
        'package.json': run('vitest run'),
        'vitest.config.ts': vitest("{ include: ['src/**/*.test.ts'] }"),
        'test/ask.test.ts': VITEST,
      },
    ],
    [
      'by the names that jest takes',
      {
        'package.json': run('jest'),
        'jest.config.js':
          "module.exports = { preset: 'ts-jest', testMatch: ['<rootDir>/src/**/*.test.ts'] };\n",
        'test/ask.test.ts': JEST,
      },
    ],
    [
      'by jest in a package.json',
      {
        'package.json': run('jest', {
          jest: { testPathIgnorePatterns: ['/node_modules/', '/test/'] },
        }),
        'test/ask.test.ts': JEST,
      },
    ],
    [
      'perhaps, by settings of another form',
      {
        'package.json': run('vitest run'),
        'vitest.config.ts': vitest("{ projects: ['./unit'] }"),
        'test/ask.test.ts': VITEST,
      },
    ],
    [
      'also by those of the other script that runs the tool',
      {
        'package.json': JSON.stringify({
          scripts: {
            test: 'vitest run',
            'test:e2e': 'vitest run --config vitest.e2e.config.ts',
          },
        }),
        'vitest.config.ts': vitest("{ exclude: ['test/**'] }"),
        'vitest.e2e.config.ts': vitest("{ include: ['e2e/**/*.test.ts'] }"),
        'test/ask.test.ts': VITEST,
      },
    ],
  ])('gives no tick, and no gap for the gate: %s', async (_, files) => {
    expect(await checksOf(files)).toEqual({ hasTest: false, gate: 'unknown' });
  });

  it('gives no tick when no script runs the tool', async () => {
    const { hasTest } = await checksOf({
      'package.json': run('eslint .'),
      'vitest.config.ts': vitest("{ exclude: ['test/**'] }"),
      'test/ask.test.ts': VITEST,
    });
    expect(hasTest).toBe(false);
  });
});

describe('a test that some settings take', () => {
  it.each<[string, Files, string]>([
    [
      'settings that choose no files',
      {
        'package.json': run('vitest run'),
        'vitest.config.ts': vitest("{ environment: 'node' }"),
        'test/ask.test.ts': VITEST,
      },
      'met',
    ],
    [
      'names of jest that fit',
      {
        'package.json': run('jest'),
        'jest.config.js':
          "module.exports = { preset: 'ts-jest', testMatch: ['<rootDir>/test/**/*.test.ts'] };\n",
        'test/ask.test.ts': JEST,
      },
      'met',
    ],
    [
      'no settings at all',
      { 'package.json': run('jest'), 'test/ask.test.ts': JEST },
      'met',
    ],
    [
      'the settings that another script names',
      {
        'package.json': JSON.stringify({
          scripts: {
            test: 'vitest run',
            'test:slow': 'vitest run --config vitest.slow.config.ts',
          },
        }),
        'vitest.config.ts': vitest("{ exclude: ['test/**'] }"),
        'vitest.slow.config.ts': vitest("{ include: ['test/**/*.test.ts'] }"),
        'test/ask.test.ts': VITEST,
      },
      'unknown',
    ],
    [
      'the settings that a step names',
      {
        'package.json': run('eslint .'),
        'vitest.config.ts': vitest("{ exclude: ['test/**'] }"),
        'vitest.slow.config.ts': vitest("{ include: ['test/**/*.test.ts'] }"),
        '.github/workflows/slow.yml':
          'on: push\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx vitest run --config vitest.slow.config.ts\n',
        'test/ask.test.ts': VITEST,
      },
      'gap',
    ],
    [
      'those of its own tool, beside another tool that leaves it out',
      {
        'package.json': run('jest && node --test'),
        'jest.config.js':
          "module.exports = { testPathIgnorePatterns: ['/test/'] };\n",
        'test/ask.test.ts': VITEST.replace("'vitest'", "'node:test'").replace(
          'expect, ',
          ''
        ),
      },
      'met',
    ],
  ])('keeps its tick: %s', async (_, files, gate) => {
    expect(await checksOf(files)).toEqual({ hasTest: true, gate });
  });
});
