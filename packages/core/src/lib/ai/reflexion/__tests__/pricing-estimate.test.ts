import {
  costLimitHelp,
  estimatePrice,
  PRICE_PER_MTOK,
  priceFor,
} from '../pricing';

describe('estimatePrice', () => {
  it.each([
    ['claude-sonnet-5-5', 'exact', 'claude-sonnet-5-5'],
    ['Claude-Sonnet-5-5', 'same-model', 'claude-sonnet-5-5'],
    ['acme/claude-opus-4-6', 'same-model', 'claude-opus-4-6'],
    ['models/gemini-3.8-flash', 'same-model', 'gemini-3.8-flash'],
    ['claude-haiku-4-5-20251001', 'same-model', 'claude-haiku-4-5'],
    ['claude-haiku-4-5-2025-10-01', 'same-model', 'claude-haiku-4-5'],
    ['gpt-6.1-sol-latest', 'same-model', 'gpt-6.1-sol'],
    ['acme/GPT-6.1-sol:free', 'same-model', 'gpt-6.1-sol'],
  ])('%s: %s, the listed price of %s', (id, basis, from) => {
    const listed = PRICE_PER_MTOK[from];

    expect(estimatePrice(id)).toEqual({
      basis,
      from,
      low: listed,
      high: listed,
    });
  });

  it.each([
    ['mistral/mistral-large', 'no-size-word'],
    ['qwen3:8b', 'no-size-word'], // a local id: its caller keeps it away
    ['constructor', 'no-size-word'], // not a row of the table
    ['auto', 'router'],
    ['openrouter/auto', 'router'],
    ['acme/router-pro', 'router'],
    ['claude-opus-5-5-fast', 'variant'], // not the listed claude-opus-5-5
    ['gpt-7-mini-batch', 'variant'],
    ['acme/sonnet-priority', 'variant'],
  ])('%s has no estimate: %s', (id, reason) => {
    expect(estimatePrice(id)).toEqual({ reason });
  });

  it('explains a router and a variant, and says when no other model is set up', () => {
    const who = { job: 'the critic', chosenBy: 'the default', instead: [] };
    const text = costLimitHelp([
      { ...who, id: 'openrouter/auto', reason: 'router', sameKey: false },
      { ...who, id: 'x/pro-fast', reason: 'variant', sameKey: true },
    ]);

    expect(text).toContain(
      'Why: openrouter/auto has no listed price and no similar listed model to estimate one from: it is a router that picks a model itself, so its price changes from call to call.'
    );
    expect(text).toContain(
      'estimate one from: it is a "fast", "batch" or "priority" variant, which is not sold at the price of the listed model.'
    );
    expect(text).toContain(
      'Who: x/pro-fast is the critic of this run, the default.'
    );
    expect(text).toContain(
      'Instead: no other model with a listed price is on the keys you have set up.'
    );
  });

  it('leaves the web price lookup (priceFor) as it was', () => {
    const pro = PRICE_PER_MTOK['gemini-3.1-pro-preview'];

    expect(priceFor('gemini-2.5-pro')).toEqual({ price: pro, exact: false });
    expect(priceFor('gpt-7-mini')).toBeUndefined();
    expect(priceFor('acme/claude-opus-4-6')).toBeUndefined();
  });
});
