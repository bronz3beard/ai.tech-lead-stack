/**
 * @jest-environment node
 */
import { callsOf, parseSource } from '../ast';
import { ownValues } from '../own-questions';
import { timeOf } from './fixtures/time-of';

/** Whether the code says itself what it gives to `ask`. */
function isOwn(text: string, others: Record<string, string> = {}): boolean {
  const files = Object.entries({ 'a.ts': text, ...others });
  const sources = new Map(
    files.map(([path, code]) => [path, parseSource({ path, text: code })])
  );
  const ask = callsOf(sources.get('a.ts')!).find((c) => c.callee === 'ask')!;
  return ask.node.arguments.every(ownValues(sources));
}

describe('a question of the code itself', () => {
  it.each([
    ["ask('x', 1, true, null, undefined);"],
    ["const a = 'x'; ask(`about ${a}`);"],
    ["ask({ text: 'x', to: ['y'] });"],
    ["const text = 'x'; ask({ text });"],
    ["for (const c of [{ q: 'x' }]) ask(c.q);"],
    ["for (const [q] of Object.entries({ x: 'y' })) ask(q);"],
    ["const all = ['x']; for (const [i, q] of all.entries()) ask(q);"],
    ["['x'].map((q) => ask(q));"],
    ["new Map([['x', 'y']]).forEach((q) => ask(q));"],
    ["const check = (q) => ask(q); check('x'); check('y');"],
    ["const run = (all = ['x']) => all.map((q) => ask(q)); run();"],
    ["ask(isLong ? 'x' : 'y');"],
    ["ask('x' + 'y');"],
    ["ask(readFileSync('a.txt', 'utf8'));"],
    ["ask(readFileSync(join(import.meta.dirname, 'a.txt'), 'utf8'));"],
    ["const FILE = 'a.txt'; ask(await readFile(FILE));"],
    ["const load = (f) => readFileSync(f); ask(load('a.txt'));"],
    ["ask(yaml.load(readFileSync('a.yml', 'utf8')).q);"],
    ["const { q } = JSON.parse(readFileSync('a.json', 'utf8')); ask(q);"],
    ["for (const f of readdirSync('cases')) ask(readFileSync(f));"],
    ["import cases from './a.json'; ask(cases[0].q);"],
    ['class A { all = ["x"]; run() { for (const q of this.all) ask(q); } }'],
  ])('%s', (text) => {
    expect(isOwn(text)).toBe(true);
  });

  it.each([
    ['ask(process.argv[2]);'],
    ['ask(readFileSync(process.argv[2]));'],
    ["ask(await prompt('What?'));"],
    ["ask(await input({ message: 'What?' }));"],
    ['app.post("/", (req) => ask(req.body.text));'],
    ['export const run = (q) => ask(q);'],
    ["const check = (q) => ask(q); check('x'); check(process.argv[2]);"],
    ['const a = b; const b = a; ask(a);'],
    ["import { q } from 'package'; ask(q);"],
    ['ask(new Date());'],
    ['ask({ ...given });'],
  ])('not %s', (text) => {
    expect(isOwn(text)).toBe(false);
  });

  it('is found in another file', () => {
    const others = { 'b.ts': "export const cases = [{ q: 'x' }];" };
    const text = "import { cases } from './b'; ask(cases[0].q);";
    expect(isOwn(text, others)).toBe(true);
    expect(isOwn(text, { 'b.ts': 'export const cases = load();' })).toBe(false);
  });

  it('is looked for in linear time', () => {
    const names = [...Array(3_000).keys()];
    const chain = names.map((i) => `const a${i + 1} = [a${i}, a${i}];`);
    const time = timeOf(() => {
      isOwn(`const a0 = 'x';\n${chain.join('\n')}\nask(a3000);`);
      isOwn(`ask([${"{ q: 'x' },".repeat(20_000)}]);`);
      isOwn(`ask(${'f('.repeat(1_000)}1${')'.repeat(1_000)});`);
    });
    expect(time).toBeLessThan(5000);
  });
});
