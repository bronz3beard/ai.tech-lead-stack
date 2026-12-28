/**
 * A scanned file may use a name that every JavaScript object has. It must mean
 * the same as any other name.
 */
import { graphOf } from './fixtures/graph-of';

/** A repository that uses `name` as a script, a command, a job, a package, a
 * folder and a model provider. */
const graphWith = (name: string) =>
  graphOf({
    'src/a.ts': [
      "import { generateText } from 'ai';",
      `import { ${name} } from '${name}';`,
      `import { model } from '${name}/model';`,
      'export const go = (q: string) =>',
      `  generateText({ model: ${name}('gpt-5'), prompt: q });`,
    ].join('\n'),
    'src/a.test.ts': `import './a';\nit('${name}', () => {});`,
    [`${name}/b.ts`]: `import '${name}';\nimport '../src/a';`,
    '.ai/skills/a.md': '---\nname: a\n---\nDo it.',
    'package.json': `{"name": "${name}", "scripts": {
      "${name}": "npm run test:unit",
      "test": "npm run ${name}",
      "test:unit": "jest",
      "eval": "npm run ${name}",
      "lint": "npm run missing-${name} && ${name} .ai/skills"
    }}`,
    '.github/workflows/ci.yml': [
      'on: pull_request',
      'jobs:',
      `  ${name}:`,
      '    needs: first',
      '    steps:',
      '      - run: npm test',
      `      - run: ${name} install`,
      `      - run: npm run not-${name} && ${name}`,
      '  first:',
      '    steps:',
      '      - run: npm run lint',
      '  second:',
      `    needs: [no-${name}, ${name}]`,
      '    steps:',
      `      - run: yarn ${name}`,
    ].join('\n'),
  });

/** The same where nothing has the name that is asked for. */
const graphWithout = (name: string) =>
  graphOf({
    'src/a.ts':
      "import { generateText } from 'ai';\nexport const go = (q: string) => generateText({ model, prompt: q });",
    'src/a.test.ts': "import './a';\nit('a', () => {});",
    'src/a.py': 'import anthropic\nclient = anthropic.Anthropic()',
    'package.json': `{"scripts": {"test": "npm run ${name}", "eval": "npm run ${name}", "check": "npm run ${name}"}}`,
    '.github/workflows/ci.yml': [
      'on: pull_request',
      'jobs:',
      '  first:',
      `    needs: ${name}`,
      '    steps:',
      '      - run: npm test',
      `      - run: npm run ${name}`,
      `      - run: yarn ${name}`,
      `      - run: ${name} install`,
    ].join('\n'),
  });

const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];

describe.each([
  ['is there', graphWith],
  ['is not there', graphWithout],
])('a name of every object that %s', (_label, graph) => {
  const answers = async (name: string) => {
    const { touchpoints, gaps } = await graph(name);
    const found = [
      ...touchpoints.map((t) => [t.id, t.present, t.unknown, t.provider]),
      ...gaps.map((g) => [g.touchpointId, g.requirement]),
    ];
    return found.map((f) => JSON.stringify(f).replaceAll(name, 'NAME'));
  };

  it.each(NAMES)('%s means what `other` does', async (name) =>
    expect(await answers(name)).toEqual(await answers('other'))
  );

  // The reader of JSON and YAML drops an entry with this name, so what runs such
  // a script runs nothing, and only the calls that are found are the same.
  it('__proto__ does not stop the scan', async () => {
    const [own, other] = await Promise.all([
      graph('__proto__'),
      graph('other'),
    ]);
    expect(own.touchpoints.map((t) => t.id)).toEqual(
      other.touchpoints.map((t) => t.id)
    );
  });
});
