/**
 * @jest-environment node
 */
import { callsOf, parseSource } from '../ast';
import { isUnasked } from '../not-asked';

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
  ])('%s', (after, wanted) => {
    const text = `it('a', async () => { await ask('x'); ${after} });`;
    const sf = parseSource({ path: 'a.test.ts', text });
    const call = callsOf(sf).find((c) => c.callee === 'ask')!.node;
    expect(isUnasked(call, 'create')).toBe(wanted);
  });

  it('is not looked for without end', () => {
    const text = `ask('x'); '${'expect(('.repeat(50_000)}';`;
    const sf = parseSource({ path: 'a.test.ts', text });
    const since = Date.now();
    isUnasked(callsOf(sf)[0].node, 'ask');
    expect(Date.now() - since).toBeLessThan(2000);
  });
});
