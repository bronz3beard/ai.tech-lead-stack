import { callsOf, parseSource } from '../ast';
import { waysOut } from '../ways-out';
import { type Files, graphOf } from './fixtures/graph-of';
import { timeOf } from './fixtures/time-of';

/** Whether a test with this code comes to `model(…)` in `ask`. */
function isReached(body: string, test: string, isUsed = true): boolean {
  const app = `export async function ask(text, isLong) { ${body} }`;
  const sources = new Map(
    Object.entries({
      'a.ts': app,
      't.ts': `import { ask } from './a';\n${test}`,
    }).map(([path, text]) => [path, parseSource({ path, text })])
  );
  const call = callsOf(sources.get('a.ts')!).find((c) => c.callee === 'model');
  return waysOut(sources)({
    check: 't.ts',
    files: new Set(sources.keys()),
    isRun: () => true,
    isUsed: () => isUsed,
  })(call!.node);
}

describe('what a test gives comes to the call', () => {
  const IF = 'if (text.trim()) return model(text);';
  it.each<[string, string, boolean]>([
    [IF, "ask('');", false],
    [IF, "ask(' '); ask('');", false],
    [IF, "ask(''); ask('a');", true],
    [IF, 'ask(load());', true],
    [IF, 'run(ask);', true],
    [IF, "ask(...['']);", true],
    ['if (!text) return 1; else return model(text);', "ask('');", false],
    ['if (text) { if (isLong) return model(text); }', "ask('a');", false],
    ['if (text) { if (isLong) return model(text); }', "ask('a', true);", true],
    ['if (cache.has(text)) return model(text);', "ask('');", true],
    ['return model(text);', "ask('');", true],
    ["return text ? model(text) : '';", "ask('');", false],
    ['return text && model(text);', "ask('');", false],
    ['return text || model(text);', "ask('');", true],
    ['return text || model(text);', "ask('a');", false],
    ['return (await load()) || model(text);', "ask('a');", true],
    ['need(text); return model(text);', "ask('');", true],
    ['for (const c of []) model(c);', "ask('');", false],
    ["for (const c of text.split('')) model(c);", "ask('');", true],
    ["if (!text.trim()) return ''; return model(text);", "ask(' ');", false],
    ["if (!text.trim()) return ''; return model(text);", "ask('a');", true],
    [
      "if (!text) { throw new Error('x'); } return model(text);",
      'ask();',
      false,
    ],
    ["if (!text) log('none'); return model(text);", "ask('');", true],
    [
      'for (const c of text) if (!c) break; return model(text);',
      "ask('');",
      true,
    ],
    // A function that throws, and one that is waited for
    ...['function need(t) {', 'async function need(t) {'].flatMap(
      (head): [string, string, boolean][] => {
        const need = `${head} if (!t) throw new Error('none'); return t; }`;
        const isAsync = head.startsWith('async');
        return [
          [`${need} need(text); return model(text);`, "ask('');", isAsync],
          [`${need} await need(text); return model(text);`, "ask('');", false],
          [`${need} const a = need(text); model(a);`, "ask('');", isAsync],
          [`${need} const a = await need(text); model(a);`, "ask('');", false],
          [`${need} const a = await need(text); model(a);`, "ask('a');", true],
        ];
      }
    ),
    // A function by its name
    ['const one = (t) => model(t); text.map(one);', 'ask([]);', false],
    ['const one = (t) => model(t); text.map(one);', "ask(['']);", true],
    ['const one = (t) => t && model(t); text.map(one);', "ask(['']);", false],
    ['const one = (t) => t && model(t); text.map(one);', "ask(['a']);", true],
    ['const one = (t) => model(t); run(one);', 'ask([]);', true],
    // The place in the list is not known, nor is what is in a long list.
    ['text.map((t, i) => i && model(t));', "ask(['a', 'b']);", true],
    ['text.map((t) => t && model(t));', `ask([${"'',".repeat(100)}]);`, false],
    ['text.map((t) => t && model(t));', `ask([${"'',".repeat(101)}]);`, true],
    // The test may only see what is given back before the call.
    ...[
      [1, false],
      [101, true],
    ].map(([count, wanted]): [string, string, boolean] => [
      `if (isOff()) return 'off'; const a = await model(text); ${'if (a) return a; '.repeat(+count)}`,
      "it('x', async () => { expect(await ask('a')).toBe('off'); });",
      !!wanted,
    ]),
    // Functions that call themselves or each other
    [
      'function f(n) { if (n) f(n - 1); } f(3); return model(text);',
      "ask('');",
      true,
    ],
    ['function f(n) { f(n); } f(3); return model(text);', "ask('');", true],
    [
      'function f(n) { if (n) g(n); } function g(n) { if (n) f(n); } f(3); return model(text);',
      "ask('');",
      true,
    ],
    [
      'function f(n) { if (!text) throw new Error(n); f(n); } f(3); return model(text);',
      "ask('');",
      false,
    ],
    [
      'return model(text);',
      "function f(n) { if (n) f(n); }\nit('x', () => { f(3); ask(''); });",
      true,
    ],
  ])('%s for %s', (body, test, wanted) => {
    expect(isReached(body, test)).toBe(wanted);
  });
});

const HEAD = `import OpenAI from 'openai';\nconst client = new OpenAI();\n`;
const ASK = 'client.responses.create({ model: "gpt-5.5", input: a })';
/** Whether a test that calls `f0('')` is a proof of the call in \`src/ask.ts\`. */
async function isProof(code: string): Promise<boolean> {
  const files: Files = {
    'package.json': '{ "scripts": { "test": "vitest run" } }',
    'src/ask.ts': `${HEAD}${code}\n`,
    'src/ask.test.ts': `import { expect, it } from 'vitest';
import { f0 } from './ask';
it('x', async () => expect(await f0('')).toBe(''));
`,
  };
  const graph = await graphOf(files);
  const call = graph.touchpoints.find((t) => t.file === 'src/ask.ts');
  return call!.present.includes('CL-TEST');
}
const chain = (length: number, last: string) =>
  Array.from(
    { length },
    (_, i) =>
      `export async function f${i}(a) { return ${i + 1 < length ? `f${i + 1}(a)` : last}; }`
  ).join('\n');

/** `f0` calls `f1`, and so on. */
const calls = (length: number, last: string) =>
  Array.from(
    { length },
    (_, i) => `function f${i}(n) { ${i + 1 < length ? `f${i + 1}(n);` : last} }`
  ).join(' ');

it('code that nothing seems to ask for may be reached', () => {
  expect(isReached('return model(text);', 'run();', false)).toBe(true);
});

it.each([
  [50, false],
  [20_000, true],
])('of %i places not each one is read', (count, wanted) => {
  const test = `it('a', async () => { ${"await ask('');".repeat(count)} });`;
  const read = () => isReached('return text && model(text);', test);
  expect(timeOf(read)).toBeLessThan(5000);
  expect(read()).toBe(wanted);
});

describe('a way out in functions that call each other', () => {
  it.each([
    [20, false],
    [60, true],
    [5000, true],
  ])('%i of them', (length, wanted) => {
    const body = `${calls(length, 'if (!n) throw new Error();')} f0(text); return model(text);`;
    expect(isReached(body, "ask('');")).toBe(wanted);
  });
});

describe('a way out far from the call', () => {
  it('is seen through some functions', async () => {
    expect(await isProof(chain(20, `a ? ${ASK} : ''`))).toBe(false);
    expect(await isProof(chain(20, ASK))).toBe(true);
    expect(await isProof(chain(60, `a ? ${ASK} : ''`))).toBe(true);
  });

  it.each([
    ['one function after the other', chain(5000, `a ? ${ASK} : ''`)],
    [
      'two ways at each step',
      `${Array.from({ length: 200 }, (_, i) => `export const f${i} = async (a) => (await f${i + 1}(a)) + (await f${i + 1}(a));`).join('\n')}
export async function f200(a) { if (!a) return ''; return ${ASK}; }`,
    ],
    [
      'one line after the other',
      `export async function f0(a) {\n${'if (a) return a;\n'.repeat(20_000)}return ${ASK};\n}`,
    ],
    [
      'one way out after the other, behind the call',
      `export async function f0(a) { if (x) { return ${ASK}; } ${'return;'.repeat(140_000)} }`,
    ],
  ])('is not looked for without end: %s', async (_, code) => {
    const since = process.threadCpuUsage();
    await isProof(code);
    const { user, system } = process.threadCpuUsage(since);
    expect((user + system) / 1000).toBeLessThan(8000);
  });
});
