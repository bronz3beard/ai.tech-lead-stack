/** @jest-environment node */
import { labEnabled } from '@/lab-flag';
import { withLab } from '../with-lab';

const setLab = (value: string | undefined) => {
  if (value === undefined) delete process.env.LAB;
  else process.env.LAB = value;
};

describe('the lab flag', () => {
  afterEach(() => setLab('on'));

  it.each([
    ['on', true],
    ['off', false],
    ['ON', false],
    ['true', false],
    ['1', false],
    ['', false],
    [undefined, false],
  ])('LAB=%s means enabled: %s', (value, expected) => {
    setLab(value);
    expect(labEnabled()).toBe(expected);
  });

  it('withLab answers 404 and never calls the handler when the lab is off', async () => {
    setLab('off');
    const handler = jest.fn(async () => new Response('secret'));
    const response = await withLab(handler)();
    expect(response.status).toBe(404);
    expect(handler).not.toHaveBeenCalled();
  });

  it('withLab passes every argument on when the lab is on', async () => {
    const handler = jest.fn(
      async (_req: Request, ctx: { params: Promise<{ id: string }> }) =>
        new Response((await ctx.params).id)
    );
    const request = new Request('http://localhost/api/x');
    const response = await withLab(handler)(request, {
      params: Promise.resolve({ id: 'p1' }),
    });
    expect(await response.text()).toBe('p1');
    expect(handler.mock.calls[0][0]).toBe(request);
  });
});
