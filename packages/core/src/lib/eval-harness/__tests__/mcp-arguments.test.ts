import { callsOf, parseSource } from '../ast';
import { importGraph } from '../import-graph';
import {
  handlerOf,
  mcpArguments,
  readArguments,
  traceArguments,
} from '../mcp-arguments';
import { touchpoint } from './fixtures/inputs';

/** What a callback does with the arguments of the tool call. */
const reading = (callback: string) => {
  const text = `on(CallToolRequestSchema, ${callback});`;
  const sf = parseSource({ path: 's.ts', text });
  const { node } = callsOf(sf).find((c) => c.callee === 'on')!;
  const r = readArguments(handlerOf(node)!);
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

it('stays fast on very many checks and uses', () => {
  const body = '{S.parse(args)}f(args);'.repeat(43_000);
  const started = Date.now();
  expect(reading(`(r) => { ${TAKE} ${body} }`)).toMatch(/^checked, f 0/);
  expect(Date.now() - started).toBeLessThan(2_000);
});

describe('the handlers in other files', () => {
  /** The functions the arguments of the tool call end in. */
  const trace = (callback: string, files: Record<string, string>) => {
    const imports = Object.keys(files).map((f) => `import './${f}';\n`);
    const text = `${imports.join('')}on(CallToolRequestSchema, ${callback});`;
    const parsed = Object.entries({ 's.ts': text, ...files }).map(
      ([path, code]) => parseSource({ path, text: code })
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
      lost: ['gone'],
    });
  });

  it('skips a function without that parameter, and says when none is left', () => {
    const files = { 'h.ts': 'function save(n) { return n.id; }' };
    expect(trace(SAVE, files)).toEqual({
      checked: [],
      read: [],
      lost: ['save'],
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
    expect(trace('makeHandler()', files).lost).toEqual(['handler']);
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

  it('does not take a file that the server does not import', () => {
    const { lost } = trace('(r) => save(1, r.params.arguments)', {});
    expect(lost).toEqual(['save']);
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
      ([path, code]) => parseSource({ path, text: code })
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
      'CL-TYPE unknown: gone',
    ],
    ['no use at all', '1', 'CL-TYPE unknown: s.ts:2'],
  ])('%s', (_label, body, expected) => {
    expect(found(`(r) => ${body}`)).toEqual([expected]);
  });
});
