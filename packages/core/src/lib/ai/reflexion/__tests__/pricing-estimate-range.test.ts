import { estimatePrice, PRICE_PER_MTOK } from '../pricing';

const price = (i: number, o: number, read?: number, write?: number) => ({
  inputUsdPerMTok: i,
  outputUsdPerMTok: o,
  cachedInputUsdPerMTok: read,
  cacheWriteUsdPerMTok: write,
});
const rates = (p: object) => Object.values(p).join('/');

describe('estimatePrice, from similar listed models', () => {
  // A fixed table, put in after the module loaded: the function reads the
  // table at call time, and these rows do not move when a real price does.
  beforeAll(() => {
    for (const id of Object.keys(PRICE_PER_MTOK)) delete PRICE_PER_MTOK[id];
    PRICE_PER_MTOK['claude-opus-5-5'] = price(4, 20, 0.2, 5);
    PRICE_PER_MTOK['claude-opus-4-6'] = price(5, 25, 0.5, 6.25);
    PRICE_PER_MTOK['claude-sonnet-5-5'] = price(2, 10, 0.2, 2.5);
    PRICE_PER_MTOK['claude-haiku-4-5'] = price(1, 5, 0.1, 1.25);
    PRICE_PER_MTOK['gemini-3.8-flash'] = price(0.75, 3.75, 0.1875);
    PRICE_PER_MTOK['gemini-3.1-pro-preview'] = price(3, 12, 0.5);
    PRICE_PER_MTOK['gpt-6.1-sol'] = price(2, 10);
  });

  // Low: the lowest listed rate of the group (here both Opus models). High:
  // 3 x the highest. A model with no cache rate counts at its input rate.
  it.each([
    ['claude-opus-7', 'family claude-opus-5-5 4/20/0.2/5 15/75/1.5/18.75'],
    ['gemini-2.5-pro', 'family gemini-3.1-pro-preview 3/12/0.5/3 9/36/1.5/9'],
    // Another vendor: every listed model with a word of the same size.
    ['gpt-7-mini', 'size-class small 0.75/3.75/0.1/0.75 3/15/0.5625/3.75'],
    // Rounded: 3 x 0.2 is 0.6, not 0.6000000000000001.
    ['xai/grok-5-sonnet', 'size-class mid 2/10/0.2/2.5 6/30/0.6/7.5'],
    ['acme/big-ultra-latest', 'size-class large 4/20/0.2/5 15/75/1.5/18.75'],
    // Two size words: the larger class, so the limit is the careful one.
    ['acme/sonnet-mini', 'size-class mid 2/10/0.2/2.5 6/30/0.6/7.5'],
  ])('%s: %s', (id, expected) => {
    const got = estimatePrice(id);
    const [low, high] = 'low' in got ? [got.low, got.high].map(rates) : [];

    expect('low' in got && `${got.basis} ${got.from} ${low} ${high}`).toBe(
      expected
    );
  });

  it.each([
    'ultramax-x', // neither "ultra" nor "max" is a whole name part
    'o1-pro', // "pro" is no size word: such models cost far more
    'gpt-5-pro',
    'minimax/abab7', // the vendor's name is not the model's
    'mistral/mistral-large', // "large" names no listed model
  ])('%s has no size word, so no estimate', (id) => {
    expect(estimatePrice(id)).toEqual({ reason: 'no-size-word' });
  });

  it('gives no estimate for a size no listed model has', () => {
    delete PRICE_PER_MTOK['claude-haiku-4-5'];
    delete PRICE_PER_MTOK['gemini-3.8-flash'];
    expect(estimatePrice('gpt-7-mini')).toEqual({ reason: 'no-size-word' });
  });
});
