/**
 * @jest-environment node
 */
import { callsOf, parseSource } from '../ast';
import { isUnasked } from '../not-asked';
import { timeOf } from './fixtures/time-of';

const IN_CLIENT = (create: string) =>
  `vi.mock('openai', () => ({ default: class { chat = { completions: { ${create} } }; } }));`;
const VARIABLES = `const create = vi.fn();\n${IN_CLIENT('create')}`;

/** What the test in `text` says after `ask('x')` of a model that the app asks
 * so. */
function isSaid(text: string, model = 'client.chat.completions.create()') {
  const sf = parseSource({ path: 'a.test.ts', text });
  const app = parseSource({ path: 'a.ts', text: model });
  const call = callsOf(sf).find((c) => c.callee === 'ask')!.node;
  return isUnasked(call, callsOf(app)[0]?.node ?? app);
}
const inTest = (after: string) =>
  `it('a', async () => { await ask('x'); ${after} });`;

describe('a model that is not asked', () => {
  it.each<[string, boolean]>([
    ['expect(create).not.toHaveBeenCalled();', true],
    ['expect(mockCreate).toHaveBeenCalledTimes(0);', true],
    ['expect(vi.mocked(client.create)).not.toBeCalled();', true],
    ['assert.equal(create.mock.callCount(), 0);', true],
    ['expect(create).toHaveBeenCalledTimes(1);', false],
    ['expect(createUser).not.toHaveBeenCalled();', false],
    ['create.mockClear(); expect(create).not.toHaveBeenCalled();', false],
    ["}); it('b', () => { expect(create).not.toHaveBeenCalled();", false],
  ])('%s', (after, wanted) => {
    const text = `const create = vi.fn();
const mockCreate = vi.fn();
vi.mock('./model', () => ({ create, client: { create: mockCreate } }));
${inTest(after)}`;
    expect(isSaid(text, 'client.create()')).toBe(wanted);
    expect(isSaid(text, '')).toBe(false);
  });

  it.each<[string, boolean]>([
    ['expect(create.mock.calls).toHaveLength(0);', true],
    ['expect(create.mock.calls).toEqual([]);', true],
    ['expect(create.mock.calls.length).toBe(0);', true],
    ['assert.strictEqual(create.mock.calls.length, 0);', true],
    ['assert.deepStrictEqual(create.mock.calls, []);', true],
    ['expect(vi.mocked(create).mock.calls).toHaveLength(0);', true],
    ['expect(create.callCount).toBe(0);', true],
    ['sinon.assert.notCalled(create);', true],
    ['expect(create.mock.calls).toHaveLength(2);', false],
    ['expect(create.mock.calls.length).toBe(1);', false],
    ['expect(create.mock.calls[0].length).toBe(0);', false],
    ['expect(create).not.toHaveBeenCalledTimes(0);', false],
    ['expect(create.mock.results).toHaveLength(0);', false],
    [
      'expect(create).not.toHaveBeenCalled(); await wait(); expect(create).toHaveBeenCalledTimes(1);',
      false,
    ],
    [
      "vi.clearAllMocks(); await ask('x'); expect(create).not.toHaveBeenCalled();",
      false,
    ],
  ])('%s', (after, wanted) => {
    expect(isSaid(`${VARIABLES}\n${inTest(after)}`)).toBe(wanted);
  });

  it.each<[string, boolean]>([
    ['expect.anything()', true],
    ['expect.any(Object)', true],
    ['expect.anything(), expect.anything()', false],
    ["expect.objectContaining({ model: 'a' })", false],
    ['', false],
  ])('not with (%s)', (values, wanted) => {
    const text = `${VARIABLES}\n${inTest(`expect(create).not.toHaveBeenCalledWith(${values});`)}`;
    expect(isSaid(text, 'client.chat.completions.create({})')).toBe(wanted);
  });

  const NOT_CALLED = 'expect(create).not.toHaveBeenCalled();';
  it.each<[string, string, string, boolean]>([
    ['a helper', `const isQuiet = () => ${NOT_CALLED}`, 'isQuiet();', true],
    [
      'a function that waits',
      `async function isQuiet() { await wait(); ${NOT_CALLED} }`,
      'await isQuiet();',
      true,
    ],
    [
      'a helper before a reset',
      `const isQuiet = () => ${NOT_CALLED}`,
      'vi.clearAllMocks(); isQuiet();',
      false,
    ],
    [
      'a helper that is not used',
      `const isQuiet = () => ${NOT_CALLED}`,
      '',
      false,
    ],
    ['a hook', `afterEach(() => { ${NOT_CALLED} });`, '', true],
    [
      'a hook after a reset',
      `afterEach(() => { vi.resetAllMocks(); ${NOT_CALLED} });`,
      '',
      false,
    ],
    [
      'a hook before the test',
      `beforeEach(() => { ${NOT_CALLED} });`,
      '',
      false,
    ],
    [
      'the hook of another group',
      `describe('b', () => { afterEach(() => { ${NOT_CALLED} }); });`,
      '',
      false,
    ],
  ])('%s', (_, before, after, wanted) => {
    const text = `${VARIABLES}\n${before}\n${inTest(after)}`;
    expect(isSaid(text)).toBe(wanted);
  });

  it.each<[string, string, boolean]>([
    ['another create', 'const tickets = { create };', false],
    ['the create of another client', IN_CLIENT('make: create'), false],
    ['a class that is declared', IN_CLIENT("'create': create"), true],
    ['a function around it', IN_CLIENT('create: (x) => create(x)'), true],
    ['a set part', 'client.chat.completions.create = create;', true],
    ['another set part', 'client.tickets.create = create;', false],
  ])('%s', (_, use, wanted) => {
    const text = `const create = vi.fn();\n${use}\n${inTest(NOT_CALLED)}`;
    expect(isSaid(text)).toBe(wanted);
  });
  it.each<[string, string, boolean]>([
    ['Completions.prototype', 'create', true],
    ['client.chat.completions', 'create', true],
    ['client.tickets', 'create', false],
    ['client.chat.completions', 'parse', false],
  ])('a spy on %s and %s', (on, name, wanted) => {
    const spy = `const create = vi.spyOn(${on}, '${name}').mockResolvedValue(1);`;
    expect(isSaid(`${spy}\n${inTest(NOT_CALLED)}`)).toBe(wanted);
  });

  it.each<[string, string, string, boolean]>([
    ['tickets.create', 'const tickets = { create: vi.fn() };', '', false],
    ['mocks.create', IN_CLIENT('create: mocks.create'), '', true],
    ['client.chat.completions.create', '', '', true],
    ['client.messages.create', '', '', false],
    [
      'generateText',
      "import { generateText } from 'ai';",
      'generateText()',
      true,
    ],
    ['streamText', "import { streamText } from 'ai';", 'generateText()', false],
    ['fetch', "vi.stubGlobal('fetch', vi.fn());", 'fetch()', true],
    [
      'asked',
      "const asked = vi.fn(); vi.stubGlobal('fetch', asked);",
      'fetch()',
      true,
    ],
    ['globalThis.fetch', '', 'fetch()', true],
  ])('%s after %s', (mock, before, model, wanted) => {
    const text = `const mocks = make();\n${before}\n${inTest(`expect(${mock}).not.toHaveBeenCalled();`)}`;
    expect(isSaid(text, model || undefined)).toBe(wanted);
  });

  it('is not looked for without end', () => {
    const text = `ask('x'); '${'expect(('.repeat(50_000)}';`;
    const many = `${VARIABLES}\n${inTest(NOT_CALLED).repeat(2_000)}`;
    const time = timeOf(() => {
      isSaid(text);
      isSaid(`${VARIABLES}\n${inTest(NOT_CALLED.repeat(10_000))}`);
      const sf = parseSource({ path: 'a.test.ts', text: many });
      for (const c of callsOf(sf))
        if (c.callee === 'ask') isUnasked(c.node, c.node);
    });
    expect(time).toBeLessThan(4000);
  });
});
