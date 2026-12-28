/**
 * @jest-environment node
 */
import { callsOf, parseSource } from '../ast';
import { nameIn, pathUses } from '../path-uses';
import { timeOf } from './fixtures/time-of';

const parse = (text: string) => parseSource({ path: 'a.ts', text });

describe('the last name in a path', () => {
  it.each<[string, string | undefined]>([
    ["use('evals/results.json');", 'results.json'],
    ["use('evals/results/');", 'results'],
    ['use(`evals/results/${day}.json`);', 'results'],
    ['use(`run-${day}/${n}.json`);', undefined],
    ["use('evals/*.json');", 'evals'],
    ["use('../results.json');", 'results.json'],
    ["use('../..');", undefined],
    ["use('my results.json');", 'my results.json'],
    ['use(`${DIR}/${n}.json`); const DIR = "out/runs";', 'runs'],
    ["use(path.join(root, 'out', 'a.json'));", 'a.json'],
    ["use(join('out', name));", 'out'],
    ["use(new URL('./a.json', import.meta.url));", 'a.json'],
    ["use(fileURLToPath(new URL('a.json', here)));", 'a.json'],
    ["use(DIR + '/a.json');", 'a.json'],
    ["use(process.argv[2] ?? 'out/a.json');", 'a.json'],
    ['use(process.argv[2]);', undefined],
    ["use(given('a.json'));", undefined],
    ["const file = join('out', file); use(file);", 'out'],
  ])('%s', (text, wanted) => {
    const call = callsOf(parse(text)).find((c) => c.callee === 'use')!;
    expect(nameIn(call.node.arguments[0])).toBe(wanted);
  });
});

describe('what gets a path', () => {
  it.each<[string, (string | null)[]]>([
    ["fs.readFileSync('evals/a.json');", ['readFileSync']],
    ["import a from './a.json';", ['import']],
    ["const a = require('./a.json');", ['require']],
    ["readFileSync(join('evals', 'a.json') as string);", ['readFileSync']],
    ["readFileSync(new URL('./a.json', here));", ['readFileSync']],
    ['readFileSync(`${root}/a.json`);', ['readFileSync']],
    ["readFileSync(root + '/a.json');", ['readFileSync']],
    [
      "const A = 'a.json'; const B = join('x', A); read(B); write(B, 1);",
      ['read', 'write'],
    ],
    ["const A = 'a.json';", []],
    ["export const A = 'a.json'; read(A);", [null, 'read']],
    ["run({ log: 'a.json' });", [null]],
    ["const a = isOn ? 'a.json' : b;", [null]],
    ["read('a.json'); read('b/a.json');", ['read', 'read']],
    ["const file = join('a.json', file);", [null]],
  ])('%s', (text, wanted) => {
    const got = pathUses(parse(text)).get('a.json') ?? [];
    expect([...got].sort()).toEqual([...wanted].sort());
  });

  it('is read in linear time', () => {
    const time = timeOf(() => {
      pathUses(parse(`x = ${"'a/b' + ".repeat(5_000)}'c';`));
      pathUses(parse(`const A = 'a';\n${'f(A);'.repeat(190_000)}`));
      pathUses(parse("const A = 'a';\nconst B = [A];\n".repeat(20_000)));
      pathUses(parse(`x${".a('p')".repeat(20_000)};`));
    });
    expect(time).toBeLessThan(8000);
  });
});
