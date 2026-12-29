import { unjudgedEvals, whyNotJudged } from '../answer-ends';
import { parseSource } from '../ast';
import { ONLY_SHOWN, ONLY_THERE } from '../note';
import { valueNamesIn } from '../sure-uses';
import { timeOf } from './fixtures/time-of';

/** Why nothing judges what `ask` gives in the file `a.ts`; empty when something
 * may. */
const whyNot = (text: string, others: Record<string, string> = {}) => {
  const files = Object.entries({ 'a.ts': text, ...others });
  const sources = new Map(
    files.map(([path, code]) => [path, parseSource({ path, text: code })])
  );
  const names = valueNamesIn(sources.get('a.ts')!);
  const starts = names.filter((id) => id.text === 'ask');
  return whyNotJudged({ starts, sources });
};

describe('what is done with an answer', () => {
  it.each([
    ["ask('x');"],
    ["await ask('x');"],
    ["void ask('x');"],
    ["console.log(await ask('x'));"],
    ["console.log(`answer: ${await ask('x')}`);"],
    ["process.stdout.write(JSON.stringify(await ask('x')));"],
    ["const { text } = await ask('x');\nconsole.log(text.trim());"],
    ["let a;\na = await ask('x');\nconsole.table([a]);"],
    [
      "const out = [];\nfor (const q of ['x']) out.push({ q, a: await ask(q) });\nfor (const { a } of out) console.log(a);",
    ],
    [
      "const by = {};\nby.x = (await ask('x')).text ?? 'none';\nconsole.log(by);",
    ],
    [
      "const a = await ask('x');\nif (a) console.log(a); else console.warn('x');",
    ],
    ["const a = await ask('x');\nconsole.log(a, a.length / 4, a.length * 2);"],
    ["const a = await ask('x');\nconsole.log(Math.round(a.length));"],
    [
      'const all = await Promise.all(texts.map(ask));\nconsole.log(all.reduce((n, a) => n + a.length, 0) / all.length);',
    ],
    ["it('x', async () => ask('x'));"],
    ["const a = await ask('x');\nit.each([a])('x', (b) => console.log(b));"],
  ])('it is only shown: %s', (text) => {
    expect(whyNot(text)).toBe(ONLY_SHOWN);
  });

  it.each([
    ["expect(await ask('x')).toBe('y');"],
    ["assert.match((await ask('x')).text, /y/);"],
    ["if ((await ask('x')) !== 'y') process.exit(1);"],
    ["const a = await ask('x');\nconsole.log(a.includes('y'));"],
    ["const a = await ask('x');\nconsole.log(a === 'y' ? 'right' : 'wrong');"],
    ["const a = await ask('x');\nif (a === 'y') right += 1;"],
    [
      "const a = await ask('x');\nif (a === 'y') console.log(a); else throw new Error('x');",
    ],
    [
      "const out = [];\nout.push(await ask('x'));\nawait db.insert(answers).values(out);",
    ],
    ["import { score } from 'autoevals';\nscore({ output: await ask('x') });"],
    ["this.answers.push(await ask('x'));"],
    ["export default await ask('x');"],
    [
      'const all = await Promise.all(texts.map(ask));\nconsole.log(all.reduce((n, a) => n + (a === b ? 1 : 0), 0) / all.length);',
    ],
    ["const a = await ask('x');\nconsole.log(Math.max(a.score, 3));"],
    ["const a = await ask('x');\nconsole.log(a.score - 3);"],
  ])('something may judge it: %s', (text) => {
    expect(whyNot(text)).toBe('');
  });

  it.each([
    ["if (!(await ask('x'))) process.exit(1);"],
    ["const a = await ask('x');\nif (a) right += 1;"],
    [
      "const a = await ask('x');\nif (a) console.log(a); else throw new Error('x');",
    ],
  ])('it is only looked whether there is one: %s', (text) => {
    expect(whyNot(text)).toBe(ONLY_THERE);
  });
});

describe('an answer that a function gets', () => {
  it.each([
    ["ask('x').then(console.log);"],
    ["ask('x').then((a) => console.log(a));"],
    ["ask('x').then(({ text }) => { console.log(text); });"],
    [
      "const all = await Promise.all(['x'].map(async (q) => ({ q, a: await ask(q) })));\nall.forEach(({ a }) => console.log(a));",
    ],
    ["const show = (a) => console.log(a);\nshow(await ask('x'));"],
    ["async function one(q) { return ask(q); }\nconsole.log(await one('x'));"],
    ['async function one(q) { return ask(q); }'],
    [
      "class Run { async one(q) { return ask(q); } }\nconsole.log(await new Run().one('x'));",
    ],
    [
      "const twice = async (go) => [await go('x')];\nconsole.log(await twice(ask));",
    ],
    [
      "import pLimit from 'p-limit';\nconst limit = pLimit(2);\nimport retry from 'async-retry';\nconsole.log(await retry(() => ask('x')));",
    ],
    ["import pc from 'picocolors';\nconsole.log(pc.green(await ask('x')));"],
    ["it('answers', async () => { console.log(await ask('x')); });"],
  ])('it is only shown: %s', (text) => {
    expect(whyNot(text)).toBe(ONLY_SHOWN);
  });

  it.each([
    [
      "const isRight = (a) => a === 'y';\nconsole.log(isRight(await ask('x')));",
    ],
    ["ask('x').then((a) => { if (a !== 'y') throw new Error('x'); });"],
    [
      "async function one(q) { return ask(q); }\nassert.equal(await one('x'), 'y');",
    ],
    [
      "class Run { async one(q) { return ask(q); } }\nassert.equal(await new Run().one('x'), 'y');",
    ],
    [
      "const twice = async (go) => [await go('x')];\nassert.equal((await twice(ask))[0], 'y');",
    ],
    ["it('answers', async () => { expect(await ask('x')).toBe('y'); });"],
    [
      "import { evalite } from 'evalite';\nevalite('x', { task: (q) => ask(q) });",
    ],
    ["ask('x').then(done);"],
  ])('something may judge it: %s', (text) => {
    expect(whyNot(text)).toBe('');
  });

  const HELPER = "import { show } from './b';\nshow(await ask('x'));";
  it.each([
    [ONLY_SHOWN, 'export function show(a) { console.log(a); }'],
    ['', "export function show(a) { console.log(a.includes('y')); }"],
    ['', "export function show(a) { if (a !== 'y') process.exitCode = 1; }"],
    [ONLY_THERE, 'export function show(a) { if (!a) process.exitCode = 1; }'],
  ])('a function of another file may judge it (%s): %s', (why, helper) => {
    expect(whyNot(HELPER, { 'b.ts': helper })).toBe(why);
  });
});

it('reads code in which functions call each other for long', () => {
  const names = Array.from({ length: 4000 }, (_, i) => `f${i}`);
  const chain = names.map(
    (f, i) => `function ${f}(a) { return ${names[i + 1] ?? 'f0'}(a); }`
  );
  const text = `${chain.join('\n')}\nconsole.log(f0(await ask('x')));`;
  expect(timeOf(() => whyNot(text))).toBeLessThan(4000);
  expect(whyNot(text)).toBe(ONLY_SHOWN);
});

it('a file that is not parsed may judge its answers', () => {
  const why = unjudgedEvals({
    touchpoints: [],
    sources: new Map(),
    graph: new Map(),
    targets: () => [],
    entries: ['evals/run.py'],
    asksIn: () => [],
  });
  expect(why('evals/run.py')).toBe('');
});
