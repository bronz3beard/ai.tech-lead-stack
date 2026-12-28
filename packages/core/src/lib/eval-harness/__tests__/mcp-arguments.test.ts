import { callsOf, parseSource } from '../ast';
import { handlerOf, readArguments } from '../mcp-arguments';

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
