import { callsOf, parseSource } from '../ast';
import { waysOut } from '../ways-out';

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
