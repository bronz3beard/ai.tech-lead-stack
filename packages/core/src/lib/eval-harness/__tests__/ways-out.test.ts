import { callsOf, parseSource } from '../ast';
import { waysOut } from '../ways-out';
import { type Files, graphOf } from './fixtures/graph-of';

/** Whether a test with this code comes to `model(…)` in `ask`. */
function isReached(body: string, test: string): boolean {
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
    isUsed: () => true,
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

describe('a way out far from the call', () => {
  it('is seen through some functions', async () => {
    expect(await isProof(chain(20, `a ? ${ASK} : ''`))).toBe(false);
    expect(await isProof(chain(20, ASK))).toBe(true);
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
  ])('is not looked for without end: %s', async (_, code) => {
    const since = Date.now();
    await isProof(code);
    expect(Date.now() - since).toBeLessThan(8000);
  });
});
