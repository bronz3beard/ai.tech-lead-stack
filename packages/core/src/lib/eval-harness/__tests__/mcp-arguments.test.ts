import { callsOf, parseSource } from '../ast';
import { importGraph } from '../import-graph';
import {
  handlerOf,
  mcpArguments,
  readArguments,
  traceArguments,
} from '../mcp-arguments';
import { SCHEMAS, touchpoint } from './fixtures/inputs';

/** What a callback does with the arguments of the tool call. */
const reading = (callback: string) => {
  const text = `on(CallToolRequestSchema, ${callback});${SCHEMAS}`;
  const sf = parseSource({ path: 's.ts', text });
  const { node } = callsOf(sf).find((c) => c.callee === 'on')!;
  const r = readArguments(handlerOf(node)!, new Map());
  return [
    ...(r.checked ? ['checked'] : []),
    ...(r.read ? ['read'] : []),
    ...(r.lost ? ['lost'] : []),
    ...r.passed.map((p) => `${p.callee ?? '?'} ${p.at}`),
  ].join(', ');
};
const TAKE = 'const { name, arguments: args } = r.params;';

it.each<[string, string, string]>([
  [
    'checked at once',
    'async (r) => run(S.parse(r.params.arguments))',
    'checked',
  ],
  [
    'checked under a name',
    `(r) => { ${TAKE} return S.safeParse(args ?? {}); }`,
    'checked',
  ],
  [
    'checked under a second name',
    '(r) => { const a = r.params.arguments as X; S.parse(a || {}); }',
    'checked',
  ],
  [
    'a destructured parameter',
    '({ params: { arguments: args } }) => S.parse(args)',
    'checked',
  ],
  [
    'checked, then read',
    `(r) => { ${TAKE} if (!S.safeParse(args).success) return; return args.id; }`,
    'checked',
  ],
  [
    'checked in one case only',
    `(r) => { ${TAKE} switch (name) { case 'a': return S.parse(args); default: return args.id; } }`,
    'checked, read',
  ],
  [
    'checked on one side only',
    '(r) => r.x ? S.parse(r.params.arguments) : load(r.params.arguments)',
    'checked, load 0',
  ],
  [
    'checked in one if only',
    `(r) => { ${TAKE} if (name === 'a') return S.parse(args); return args.id; }`,
    'checked, read',
  ],
  [
    'checked after an and',
    `(r) => { ${TAKE} name && S.parse(args); return args.id; }`,
    'checked, read',
  ],
  ['read', `(r) => { ${TAKE} return args!.id; }`, 'read'],
  ['read by index', "(r) => r.params.arguments['id']", 'read'],
  [
    'read by destructuring',
    '(r) => { const { id } = r.params.arguments; }',
    'read',
  ],
  [
    'only the text is parsed',
    '(r) => JSON.parse(r.params.arguments)',
    'parse 0',
  ],
  [
    'passed on',
    `(r) => { ${TAKE} return h.save(name, args || {}); }`,
    'save 1',
  ],
  ['the request passed on', '(r) => save(r)', 'save 0'],
  [
    'passed to a function without a name',
    '(r) => map[r.params.name](r.params.arguments)',
    '? 0',
  ],
  [
    'read before the check',
    `(r) => { ${TAKE} remove(args.id); return S.parse(args); }`,
    'checked, read',
  ],
  [
    'passed on before the check',
    `(r) => { ${TAKE} save(args); return S.parse(args); }`,
    'checked, save 0',
  ],
  [
    'checked in the same call',
    `(r) => { ${TAKE} return save(S.parse(args), args); }`,
    'checked',
  ],
  [
    'checked, and the answer left out',
    `(r) => { ${TAKE} S.safeParse(args); return args.id; }`,
    'read',
  ],
  [
    'checked, and the answer never looked at',
    `(r) => { ${TAKE} const ok = S.safeParse(args); return args.id; }`,
    'read',
  ],
  [
    'checked, and the answer taken apart',
    `(r) => { ${TAKE} const { success } = S.safeParse(args); if (!success) return; return args.id; }`,
    'checked',
  ],
  [
    'checked without waiting for it',
    `(r) => { ${TAKE} S.parseAsync(args); return args.id; }`,
    'read',
  ],
  [
    'checked, and waited for',
    `async (r) => { ${TAKE} await S.parseAsync(args); return args.id; }`,
    'checked',
  ],
  [
    'checked, and the failure caught where it is awaited',
    `async (r) => { ${TAKE} await S.parseAsync(args).catch(() => {}); return args.id; }`,
    'read',
  ],
  [
    'checked in a promise that is awaited later',
    `async (r) => { ${TAKE} const p = S.parseAsync(args); await p; return args.id; }`,
    'checked',
  ],
  [
    'checked, and the caught answer looked at',
    `async (r) => { ${TAKE} const a = await S.parseAsync(args).catch(() => null); if (!a) return; return a.id; }`,
    'checked',
  ],
  [
    'checked, and a callback used',
    `async (r) => { ${TAKE} return S.parseAsync(args).then((a) => a.id); }`,
    'checked',
  ],
  [
    'checked, with the good path inside',
    `async (r) => { ${TAKE} const v = S.safeParse(args); if (v.success) { return args.id; } return; }`,
    'checked',
  ],
  [
    'checked, with a throw in the else',
    `async (r) => { ${TAKE} const v = S.safeParse(args); if (v.success) log(); else throw v.error; return args.id; }`,
    'checked',
  ],
  [
    'checked by its error',
    `async (r) => { ${TAKE} const { error } = S.safeParse(args); if (error) throw error; return args.id; }`,
    'checked',
  ],
  [
    'checked by a comparison',
    `async (r) => { ${TAKE} if (S.safeParse(args).success === false) throw E; return args.id; }`,
    'checked',
  ],
  [
    'checked before a condition',
    `async (r) => { ${TAKE} return S.safeParse(args).success ? args.id : null; }`,
    'checked',
  ],
  [
    'checked before an and',
    `async (r) => { ${TAKE} return S.safeParse(args).success && args.id; }`,
    'checked',
  ],
  [
    'checked under a boolean name',
    `async (r) => { ${TAKE} const ok = S.safeParse(args).success; if (!ok) return; return args.id; }`,
    'checked',
  ],
  [
    'checked in a variable that is set later',
    `async (r) => { ${TAKE} let v; v = S.safeParse(args); if (!v.success) return; return args.id; }`,
    'checked',
  ],
  [
    'checked by a function that gets the answer',
    `async (r) => { ${TAKE} const v = S.safeParse(args); assertOk(v); return args.id; }`,
    'checked, lost',
  ],
  [
    'checked, and the bad path goes on',
    `async (r) => { ${TAKE} const v = S.safeParse(args); if (!v.success) fail(); return args.id; }`,
    'checked, lost',
  ],
  [
    'used on the bad path',
    `async (r) => { ${TAKE} const v = S.safeParse(args); if (!v.success) return remove(args); return v.data; }`,
    'checked, lost',
  ],
  [
    'shown in the error of the bad path',
    `async (r) => { ${TAKE} if (!S.safeParse(args).success) throw new Error(\`bad: \${JSON.stringify(args)}\`); return args.id; }`,
    'checked',
  ],
  [
    'checked only when another value is set',
    `async (r) => { ${TAKE} if (name && !S.safeParse(args).success) return; return args.id; }`,
    'checked, read',
  ],
  [
    'used in the catch of the check',
    `async (r) => { ${TAKE} try { return S.parse(args); } catch { return args.id; } }`,
    'checked, read',
  ],
  [
    'used after a finally',
    `async (r) => { ${TAKE} try { S.parse(args); } finally { done(); } return args.id; }`,
    'checked',
  ],
  ['checked later', '(r) => S.parseAsync(r.params.arguments)', 'checked'],
  [
    'checked later, without a throw',
    'async (r) => { const a = await S.safeParseAsync(r.params.arguments); return a.data; }',
    'checked',
  ],
  [
    'written to the log first',
    `(r) => { ${TAKE} console.error('call', args); console.log(args.id); switch (name) { case 'a': return S.parse(args); } }`,
    'checked',
  ],
  [
    'read by a name in brackets',
    "(r) => { if (r.x) return S.parse(r.params.arguments); return remove(r.params['arguments'].id); }",
    'checked, read',
  ],
  [
    'taken apart by a name in quotes',
    "(r) => { const { 'arguments': a } = r.params; return remove(a.id); }",
    'read',
  ],
  [
    'maybe read by a name in a variable',
    '(r) => remove(r.params[key].id)',
    'lost',
  ],
  [
    'given to a class in the log',
    `(r) => { ${TAKE} console.log(new Deleter(args)); return S.parse(args); }`,
    'checked, lost',
  ],
  [
    'given to an error in the log',
    `(r) => { ${TAKE} console.log(new TypeError(args.id)); return S.parse(args); }`,
    'checked',
  ],
  [
    'written to a logger first',
    `(r) => { ${TAKE} logger.info({ args }, 'call'); return S.parse(args); }`,
    'checked',
  ],
  [
    'written to the log as text',
    `(r) => { ${TAKE} console.error('call ' + JSON.stringify(args), String(args.id)); return S.parse(args); }`,
    'checked',
  ],
  [
    'written to the log by a call',
    `(r) => { ${TAKE} console.log(save(args)); }`,
    'save 0',
  ],
  ['put in an object', `(r) => { ${TAKE} return save({ args }); }`, 'lost'],
  ['only tested', `(r) => { ${TAKE} if (!args) return; }`, ''],
  [
    'another value of that name',
    `(r) => { ${TAKE} return other.args.id; }`,
    '',
  ],
])('%s', (_label, callback, expected) => {
  expect(reading(callback)).toBe(expected);
});

it.each([
  ['checks and uses', '{S.parse(args)}f(args);', 43_000, /^checked, f 0/],
  [
    'answers of one name',
    '{const v=S.safeParse(args);if(!v.success)return}f(args);',
    17_000,
    /^checked, f 0/,
  ],
])(
  'stays fast on very many %s',
  (_label, part, times, expected) => {
    const { user } = process.cpuUsage();
    expect(reading(`(r) => { ${TAKE} ${part.repeat(times)} }`)).toMatch(
      expected
    );
    // The time of this process, so that a busy machine does not count. It takes 1.5 s
    // on a fast computer; one in CI may need three times as long.
    expect(process.cpuUsage().user - user).toBeLessThan(8_000_000);
  },
  30_000
);

describe('the handlers in other files', () => {
  /** The functions the arguments of the tool call end in. */
  const trace = (
    callback: string,
    files: Record<string, string>,
    server = ''
  ) => {
    const imports = Object.keys(files).map((f) => `import './${f}';\n`);
    const text = `${imports.join('')}${server}\non(CallToolRequestSchema, ${callback});`;
    const parsed = Object.entries({ 's.ts': text, ...files }).map(
      ([path, code]) => parseSource({ path, text: `${code}${SCHEMAS}` })
    );
    const { node } = callsOf(parsed[0]).find((c) => c.callee === 'on')!;
    return traceArguments({
      call: node,
      sources: new Map(parsed.map((sf) => [sf.fileName, sf])),
      graph: importGraph(parsed),
    });
  };
  const SAVE = '(r) => h.save(r.params.name, r.params.arguments)';
  const CHECKS = 'export function save(n, args) { return S.parse(args); }';

  it('follows a method that hands over to a function of the same name', () => {
    // prettier-ignore
    const files = {
      'h.ts': "import { save } from './k';\nclass H {\n  save(n, args) { return save(n, args); }\n}\n",
      'k.ts': '\n\nexport async function save(n, input) { return input.id; }',
    };
    expect(trace(SAVE, files)).toEqual({
      checked: [],
      read: ['save k.ts:3'],
      lost: [],
    });
    expect(trace(SAVE, { ...files, 'k.ts': CHECKS })).toEqual({
      checked: ['save k.ts:1'],
      read: [],
      lost: [],
    });
  });

  it('reads every function of that name', () => {
    const files = {
      'h.ts': CHECKS,
      'k.ts': 'const save = (n, a) => a.id;',
      'm.ts': 'const o = { save: (n, a) => gone(a) };',
    };
    expect(trace(SAVE, files)).toEqual({
      checked: ['save h.ts:1'],
      read: ['save k.ts:1'],
      lost: ['gone m.ts:1'],
    });
  });

  it('skips a function without that parameter, and says when none is left', () => {
    const files = { 'h.ts': 'function save(n) { return n.id; }' };
    expect(trace(SAVE, files)).toEqual({
      checked: [],
      read: [],
      lost: ['save s.ts:3'],
    });
    const both = trace(SAVE, { ...files, 'k.ts': CHECKS });
    expect(both).toEqual({ checked: ['save k.ts:1'], read: [], lost: [] });
  });

  it('follows the whole request, and a handler given by name', () => {
    const files = {
      'h.ts': 'const go = async ({ params }) => save(1, params.arguments);',
      'k.ts': CHECKS,
    };
    const found = { checked: ['save k.ts:1'], read: [], lost: [] };
    expect(trace('(r) => go(r)', files)).toEqual(found);
    expect(trace('go', files)).toEqual(found);
    expect(trace('makeHandler()', files).lost).toEqual(['handler s.ts:4']);
  });

  it('ends when functions call each other', () => {
    const files = {
      'h.ts': 'function a(x) { b(x); }\nfunction b(x) { a(x); }',
    };
    expect(trace('(r) => a(r.params.arguments)', files)).toEqual({
      checked: [],
      read: [],
      lost: [],
    });
  });

  it('follows a long chain of functions, and of names for one', () => {
    const chain = (step: (i: number) => string) =>
      Array.from({ length: 5_000 }, (_, i) => step(i)).join('\n');
    const end = 'function f5000(x) { return S.parse(x); }';
    const found = { checked: ['f5000 h.ts:5001'], read: [], lost: [] };
    const calls = chain((i) => `function f${i}(x) { return f${i + 1}(x); }`);
    const names = chain((i) => `const f${i} = f${i + 1};`);
    for (const text of [calls, names])
      expect(
        trace('(r) => f0(r.params.arguments)', { 'h.ts': `${text}\n${end}` })
      ).toEqual(found);
  });

  // The file also has functions called `handler` and `save` that do check.
  // prettier-ignore
  it.each<[string, string, string, string]>([
    ['a map of functions', 'const tools = { rm, ok };', 'const handler = tools[r.n]; handler(ARGS)', 'ok, not rm'],
    ['a map by a second name', 'const tools = { rm, ok };\nconst run = tools;', 'run[r.n]!(ARGS)', 'ok, not rm'],
    ['a map of checked functions', 'const tools = { ok, b: (a) => S.parse(a), c(a) { S.parse(a); } } as X;', 'tools[r.n](ARGS)', 'b, c, ok'],
    ['a map with a part not seen', 'const tools = { ok, ...more };', 'tools[r.n](ARGS)', '? handler'],
    ['a map with a made function', 'const tools = { ok, b: wrap(rm) };', 'tools[r.n](ARGS)', 'ok, ? handler'],
    ['a map that gets another function', 'const tools = { ok };\ntools.b = rm;', 'tools[r.n](ARGS)', '? handler'],
    ['a map that may get another function', 'const tools = { ok };\ntools.b ||= rm;', 'tools[r.n](ARGS)', '? handler'],
    ['a map that gets one where none was', 'const tools = { ok };\ntools["b"] ??= rm;', 'tools[r.n](ARGS)', '? handler'],
    ['a map that gets another map', 'const tools = { ok };\nObject.assign(tools, more);', 'tools[r.n](ARGS)', '? handler'],
    ['a map from elsewhere', '', 'const handler = tools[r.n]; handler(ARGS)', '? handler'],
    ['a function taken out of a map', '', 'const { handler } = tools[r.n]; handler(ARGS)', '? handler'],
    ['a function set later', '', 'let handler = rm; handler = more; handler(ARGS)', '? handler'],
    ['a parameter', '', 'all.map((handler) => handler(ARGS))', '? handler'],
    ['a constant for another function', '', 'const handler = rm; handler(ARGS)', 'not rm'],
    ['an import from a package', "import { save } from 'x';", 'save(ARGS)', '? save'],
    ['an import by a path alias', "import { save } from '@/x';", 'save(ARGS)', '? save'],
    ['an import under another name', "import { load as save } from './h';", 'save(ARGS)', 'not load'],
    ['a property for another function', 'const h = { save: rm };', 'h.save(ARGS)', 'save, not rm'],
    ['a property with a made function', 'const h = { save: wrap(rm) };', 'h.save(ARGS)', 'save, ? save'],
    ['a property with itself', 'const h = { save: old.save };', 'h.save(ARGS)', 'save, ? save'],
  ])('follows %s', (_label, head, body, expected) => {
    const files = {
      'h.ts': 'export const save = (a) => S.parse(a);\nexport function load(a) { return a.id; }\nconst handler = (a) => S.parse(a);',
    };
    const server = `${head}\nfunction rm(a) { del(a.path); }\nfunction ok(a) { S.parse(a); }`;
    const callback = `(r) => { ${body.replace('ARGS', 'r.params.arguments')}; }`;
    const { checked, read, lost } = trace(callback, files, server);
    const name = (label: string) => label.split(' ')[0];
    expect([...checked.map(name), ...read.map((l) => `not ${name(l)}`), ...lost.map((l) => `? ${name(l)}`)].join(', ')).toBe(expected);
  });

  it('does not take a file that the server does not import', () => {
    const { lost } = trace('(r) => save(1, r.params.arguments)', {});
    expect(lost).toEqual(['save s.ts:2']);
  });
});

describe('what the checks and the notes say', () => {
  // prettier-ignore
  const files = {
    'h.ts': 'export function save(args) {\n  return S.safeParse(args);\n}\nexport function load(args) {\n  return args.id;\n}\n',
  };
  const found = (callback: string) => {
    const text = `import './h';\nserver.setRequestHandler(CallToolRequestSchema, ${callback});`;
    const parsed = Object.entries({ 's.ts': text, ...files }).map(
      ([path, code]) => parseSource({ path, text: `${code}${SCHEMAS}` })
    );
    const { controls, notes } = mcpArguments({
      touchpoints: [
        touchpoint({
          id: 't',
          file: 's.ts',
          line: 2,
          callee: 'setRequestHandler',
          class: 'mcp-tool-surface',
        }),
      ],
      sources: new Map(parsed.map((sf) => [sf.fileName, sf])),
      graph: importGraph(parsed),
    });
    return [
      ...controls.map((c) => c.evidence),
      ...notes.map((n) => `${n.rung} ${n.state}: ${n.evidence.join(', ')}`),
    ];
  };

  it.each<[string, string, string]>([
    [
      'all checked',
      'save(r.params.arguments)',
      'the arguments are checked in save h.ts:1',
    ],
    [
      'one unchecked',
      '[save(r.params.arguments), load(r.params.arguments), gone(r.params.arguments)]',
      'CL-TYPE absent: load h.ts:4',
    ],
    [
      'one not found',
      '[save(r.params.arguments), gone(r.params.arguments)]',
      'CL-TYPE unknown: gone s.ts:2',
    ],
    ['no use at all', '1', 'CL-TYPE unknown: s.ts:2'],
  ])('%s', (_label, body, expected) => {
    expect(found(`(r) => ${body}`)).toEqual([expected]);
  });
});
