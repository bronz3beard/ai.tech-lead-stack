import ts from 'typescript';

import { callsOf, parseSource } from '../ast';
import { valuesGiven } from '../given-values';
import { isGivenBy, isRefused, isUnasked, wantedOf } from '../wanted-answers';

/** Whether a test may only see what the last line of `way` gives. */
function isSeen(test: string, way: string): boolean {
  const { valueOf } = valuesGiven(new Map());
  const sf = parseSource({ path: 'a.test.ts', text: test });
  const call = callsOf(sf).find((c) => c.callee === 'ask')!.node;
  const scope = new Map();
  const wanted = wantedOf(call, (e) => valueOf(e, scope));
  const app = parseSource({ path: 'a.ts', text: `function f() { ${way} }` });
  const { body } = app.statements[0] as ts.FunctionDeclaration;
  const out = body!.statements.at(-1) as ts.ReturnStatement;
  return (
    wanted.length > 0 &&
    wanted.every((w) =>
      isGivenBy(out, w, (e, part) => (e ? valueOf(e, scope, part) : undefined))
    )
  );
}

describe('what a test waits for', () => {
  it.each<[string, string, boolean]>([
    ["expect(await ask('x')).toBe('');", "return '';", true],
    ["expect(await ask('x')).toBe('ok');", "return '';", false],
    ["expect(await ask('x')).not.toBe('');", "return '';", false],
    ["expect(await ask('x')).toBeUndefined();", 'return;', true],
    ["expect(await ask('x')).toBeNull();", 'return;', false],
    ["expect(await ask('x')).toBeTruthy();", "return 'a';", false],
    ["const a = await ask('x'); expect(a).toBe('');", "return '';", true],
    [
      'const a = (await ask(a)); const b = b; expect(a).toBe(1);',
      'return 1;',
      true,
    ],
    [
      "const a = await ask('x'); expect(a.ok).toBe(false);",
      'return { ok: false };',
      true,
    ],
    [
      "const { ok } = await ask('x'); expect(ok).toBe(true);",
      'return { ok: false };',
      false,
    ],
    [
      "const { ok: is } = await ask('x'); expect(is).toBe(false);",
      'return { ok: false };',
      true,
    ],
    ["expect((await ask('x')).trim()).toBe('');", "return '';", false],
    ["expect(await ask('x')).toEqual([{ a: 1 }]);", 'return [{a: 1}];', true],
    ["expect(await ask('x')).toEqual(rows);", 'return cache.get(x);', false],
    ["await expect(ask('x')).resolves.toBe('');", "return '';", true],
    [
      "await expect(ask('x')).rejects.toThrow('no key');",
      "throw new Error('no key: set it');",
      true,
    ],
    [
      "await expect(ask('x')).rejects.toThrow('too fast');",
      "throw new Error('no key');",
      false,
    ],
    [
      "await expect(ask('x')).rejects.toThrow(/no (?:key|name)/);",
      "throw new Error('no name');",
      true,
    ],
    [
      "await expect(ask('x')).rejects.toThrow(TooFast);",
      "throw new Error('no key');",
      false,
    ],
    [
      "await expect(ask('x')).rejects.toThrow(TooFast);",
      'throw new TooFast(1);',
      true,
    ],
    ["expect(() => ask('x')).toThrow();", "throw new Error('no key');", true],
    ["expect(() => ask('x')).toThrow();", "return '';", false],
    ["assert.equal(await ask('x'), '');", "return '';", true],
    ["assert.deepStrictEqual(await ask('x'), []);", 'return [];', true],
    [
      "await assert.rejects(ask('x'), /no key/);",
      "throw new Error('no key');",
      true,
    ],
    ["await assert.rejects(() => ask('x'));", "return '';", false],
    ["await ask('x');", 'return;', false],
    ["expect(await ask('x')).toContain('off');", "return 'It is off.';", true],
    ["expect(await ask('x')).toContain('ok');", "return 'It is off.';", false],
    [
      "expect(await ask('x')).toMatch(/is OFF/i);",
      "return 'It is off.';",
      true,
    ],
    ["expect(await ask('x')).toMatch(rule);", "return 'It is off.';", false],
    // A name of the test is not that of the app.
    ["expect(await ask('x')).toBe(answer);", 'return answer;', false],
    ["expect(await ask('x')).toEqual({ text });", 'return { text };', false],
    ["expect(await ask('x')).toEqual([a.b]);", 'return [a.b];', false],
    [
      "expect(await ask('x')).toMatchObject({ text });",
      'return { text };',
      false,
    ],
    [
      "expect(await ask('x')).toEqual({ text: undefined });",
      'return { text: undefined };',
      true,
    ],
    // One word of an error is not enough.
    [
      "await expect(ask('x')).rejects.toThrow('sum: too fast');",
      "throw new Error('sum: too long');",
      false,
    ],
    [
      "await expect(ask('x')).rejects.toThrow(/sum: too fast/);",
      "throw new Error('sum: too long');",
      false,
    ],
    [
      "await expect(ask('x')).rejects.toThrow();\ncreate.mockRejectedValue(1);",
      "throw new Error('no key');",
      false,
    ],
  ])('%s and %s', (test, way, wanted) => {
    expect(isSeen(test, way)).toBe(wanted);
  });
});

describe('a request that the test wants to be refused', () => {
  it.each<[string, boolean]>([
    ["expect((await app.request('/ask')).status).toBe(400);", true],
    ["const r = await app.request('/ask'); expect(r.status).toBe(200);", false],
    ["const r = await app.request('/ask'); expect(r.status).toBe(502);", false],
    ["await request(app).post('/ask').send({}).expect(422);", true],
    ["await request(app).post('/ask').send({}).expect(200);", false],
    ["await request(app).post('/ask').expect(400).expect({ a: 1 });", true],
    [
      "const post = (body) => app.request('/ask', { body });\nit('a', async () => { const r = await post(''); expect(r.status).toBe(400); });",
      true,
    ],
    [
      "async function post(body) { return app.request('/ask', { body }); }\nit('a', async () => { const r = await post(''); expect(r.status).toBe(400); });\nit('b', async () => { await post('a'); });",
      false,
    ],
    ["const again = () => again(app.request('/ask'));", false],
    ["await app.request('/ask');", false],
    [
      "const r = await POST(new Request('http://a/ask')); expect(r.ok).toBe(false);",
      true,
    ],
    [
      "const r = await POST(new Request('http://a/ask')); expect(r.ok).toBe(true);",
      false,
    ],
    ["const r = await post('x'); expect(r.ok).toBe(false);", false],
    ["const r = await app.request('/ask'); expect(r.status).toBe(429);", false],
    [
      "const r = await app.request('/ask'); expect(r.status).toBe(400);\ncreate.rejects(new Error('down'));",
      false,
    ],
    [
      "const r = await app.request('/ask'); expect(r.status).toBe(400);\nawait assert.rejects(ask(''));",
      true,
    ],
  ])('%s', (text, wanted) => {
    const sf = parseSource({ path: 'a.test.ts', text });
    const call = callsOf(sf).find((c) => /^(?:post|request)$/i.test(c.callee));
    const made = callsOf(sf).find((c) => c.receiver === 'app') ?? call;
    expect(isRefused(made!.node)).toBe(wanted);
  });
});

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
    const text = `it('a', async () => { await ask('x'); ${after} });`;
    const sf = parseSource({ path: 'a.test.ts', text });
    const call = callsOf(sf).find((c) => c.callee === 'ask')!.node;
    expect(isUnasked(call, 'create')).toBe(wanted);
    expect(isUnasked(call, '')).toBe(false);
  });

  it('is not looked for without end', () => {
    const text = `ask('x'); '${'expect(('.repeat(50_000)}';`;
    const sf = parseSource({ path: 'a.test.ts', text });
    const since = Date.now();
    isUnasked(callsOf(sf)[0].node, 'ask');
    expect(Date.now() - since).toBeLessThan(2000);
  });
});
