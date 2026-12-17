import { load } from '../loaded';

describe('load', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('passes the data through when the query succeeds', async () => {
    await expect(load('Spend', Promise.resolve(0))).resolves.toEqual({ ok: true, data: 0 });
  });

  it('returns a named failure, never a zero, when the query fails', async () => {
    const missingColumn = Object.assign(new Error('column "domain" does not exist'), { code: 'P2022' });
    const result = await load('Spend', Promise.reject(missingColumn));
    expect(result).toEqual({ ok: false, error: 'Spend could not be loaded (database error P2022).' });
    expect(console.error).toHaveBeenCalledWith('[dashboard] Spend failed to load:', missingColumn);
  });

  it('keeps the database message out of the page', async () => {
    const result = await load('Sessions', Promise.reject(new Error('password authentication failed for user x')));
    expect(result).toEqual({ ok: false, error: 'Sessions could not be loaded.' });
  });
});
