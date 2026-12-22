import {
  costLimitHelp,
  estimatedCostNote,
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

    expect(estimatePrice(id)).toEqual({ basis, from, high: listed });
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
    ['gpt-7-mini-image', 'variant'],
    ['acme/mini-tts', 'variant'],
    ['gpt-7-audio-mini', 'variant'],
    ['gpt-realtime-mini', 'variant'],
    ['claude-sonnet-5-5:fast', 'variant'],
    ['anthropic/claude-opus-5-5:realtime', 'variant'],
    ['openrouter/claude-opus-5-5:auto', 'router'],
    ['gemini-live-3-flash', 'variant'],
  ])('%s has no estimate: %s', (id, reason) => {
    expect(estimatePrice(id)).toEqual({ reason });
  });

  it('explains a router and a variant, and says when no other model is set up', () => {
    const who = { job: 'the critic', chosenBy: 'the default', instead: [] };
    const text = costLimitHelp(
      [
        { ...who, id: 'openrouter/auto', reason: 'router', sameKey: false },
        { ...who, id: 'x/pro-fast', reason: 'variant', sameKey: true },
        { ...who, id: 'y/z', reason: 'router', sameKey: true, setting: 'M_X' },
      ],
      { from: 'tool' }
    );

    expect(text).toContain(
      'Why: openrouter/auto has no listed price and no similar listed model to estimate one from: it is a router that picks a model itself, so its price changes from call to call.'
    );
    expect(text).toContain(
      'estimate one from: its name has "fast", "batch", "priority", "image", "tts", "audio", "realtime" or "live" in it, and such a model is often sold at a different price from the same name without that word.'
    );
    expect(text).toContain(
      'Who: x/pro-fast is the critic of this run, the default.'
    );
    expect(text).toContain(
      'To change the model: no setting of this run chose x/pro-fast, so use one of the two ways below.'
    );
    expect(text).toContain(
      "To change the model: no other model with a listed price is on the keys this run uses. Add a key for a vendor with listed models, then set M_X to one of them in the env block of the toolbox's server in your editor's MCP settings, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env, then restart the server."
    );
  });

  it.each([
    [
      'flag',
      'The cost limit comes from --max-cost-usd on the command.',
      'To run without a cost limit: leave out --max-cost-usd, and unset REFLEXION_MAX_COST_USD if it is set.',
      'To limit tokens instead: do the same and add --max-tokens 200000.',
    ],
    [
      'env',
      'The cost limit comes from REFLEXION_MAX_COST_USD in the environment the command runs in.',
      'To run without a cost limit: unset REFLEXION_MAX_COST_USD.',
      'To limit tokens instead: do the same and add --max-tokens 200000 to the command.',
    ],
    [
      'runner',
      'The cost limit is set by the GitHub issue runner on every run, from the repository variable REFLEXION_MAX_COST_USD (3 when it is unset). To raise it: repository Settings, Secrets and variables, Actions, Variables. A higher limit does not lift this refusal.',
      'To run without a cost limit: not possible in the issue runner. The limit cannot be removed here.',
      'To limit tokens instead: not possible in the issue runner either: it passes no token limit. So every model of a run here must have a listed price or an estimate.',
    ],
    [
      'tool',
      'The cost limit comes from budget.maxCostUsd in the reflexion_loop call.',
      'To run without a cost limit: call reflexion_loop without budget.maxCostUsd.',
      'To limit tokens instead: call it with budget.maxTotalTokens, for example 200000, and without budget.maxCostUsd.',
    ],
    [
      'answer',
      'The cost limit comes from your maxCostUsd answer on resume.',
      'To run without a cost limit: resume again without the maxCostUsd answer. A limit of the run or of the command then applies, if there is one.',
      'To limit tokens instead: resume again without it and, on the command, add --max-tokens 200000.',
    ],
    [
      undefined,
      'The cost limit is --max-cost-usd or REFLEXION_MAX_COST_USD on the command, budget.maxCostUsd in the reflexion_loop tool, or a maxCostUsd answer on resume.',
      'To run without a cost limit: leave that one out.',
      'To limit tokens instead: also use --max-tokens 200000 on the command, or budget.maxTotalTokens in the tool.',
    ],
  ] as const)('says how to change a limit set by %s', (from, ...lines) => {
    expect(costLimitHelp([], { from })).toBe(lines.join('\n'));
  });

  const newRun = [
    'To run without a cost limit: start a new run without one. A cost limit is saved with its run: a limit you pass on resume replaces it, and nothing removes it.',
    'To limit tokens instead: start a new run with a token limit and no cost limit (--max-tokens 200000 on the command, budget.maxTotalTokens in the reflexion_loop tool).',
  ];
  it('says to unset the variable too when a saved limit came from it', () => {
    expect(costLimitHelp([], { from: 'env', saved: true })).toBe(
      [
        'The cost limit comes from REFLEXION_MAX_COST_USD in the environment the command runs in.',
        'To run without a cost limit: start a new run without one, and with REFLEXION_MAX_COST_USD unset. A cost limit is saved with its run: a limit you pass on resume replaces it, and nothing removes it.',
        'To limit tokens instead: start a new run with a token limit and no cost limit, and with REFLEXION_MAX_COST_USD unset (--max-tokens 200000 on the command, budget.maxTotalTokens in the reflexion_loop tool).',
      ].join('\n')
    );
  });

  it.each([
    [
      { from: 'saved' },
      'The cost limit was saved with this run in an earlier session. To change it, resume with --max-cost-usd and the new value on the command: it replaces the saved one. The reflexion_resume tool takes no limit, so there it stays as saved.',
    ],
    [
      { from: 'flag', saved: true },
      'The cost limit comes from --max-cost-usd on the command.',
    ],
    [{ from: 'runner', saved: true }, undefined],
    [
      { from: 'answer', saved: true },
      'The cost limit comes from your maxCostUsd answer on resume.',
    ],
  ] as const)('tells the truth about a saved limit: %j', (limit, first) => {
    const text = costLimitHelp([], limit);

    if (first) expect(text).toBe([first, ...newRun].join('\n'));
    // The issue runner passes its limit on every reply: nothing is "saved" there.
    else expect(text).toBe(costLimitHelp([], { from: 'runner' }));
  });

  it('writes the estimate note: which models, on what basis, at what price', () => {
    const high = { inputUsdPerMTok: 3, outputUsdPerMTok: 15 };
    const opus = 'claude-opus-5-5, claude-opus-4-6';
    const estimatedModels = [
      { id: 'acme/x-mini', basis: 'size-class', from: 'small', high },
      { id: 'claude-opus-7', basis: 'family', from: opus, high },
      { id: 'acme/o', basis: 'same-model', from: 'claude-opus-4-6', high },
    ] as const;

    expect(estimatedCostNote({ estimatedModels: [...estimatedModels] })).toBe(
      'Cost estimated: these models are not in the price list under the name used. ' +
        'acme/x-mini was counted like the listed models of the small size class, at $3.00 per million input tokens and $15.00 per million output tokens (3 times the highest listed price in that group). ' +
        'claude-opus-7 was counted like the listed claude-opus-5-5, claude-opus-4-6, at $3.00 per million input tokens and $15.00 per million output tokens (3 times the highest listed price in that group). ' +
        'acme/o was counted at the listed price of claude-opus-4-6. ' +
        'The recorded cost and any cost limit use these prices, so the real cost is likely lower.'
    );
    expect(estimatedCostNote({ estimatedModels: [] })).toBeUndefined();
    expect(estimatedCostNote({})).toBeUndefined();
  });

  it('leaves the web price lookup (priceFor) as it was', () => {
    const pro = PRICE_PER_MTOK['gemini-3.1-pro-preview'];

    expect(priceFor('gemini-2.5-pro')).toEqual({ price: pro, exact: false });
    expect(priceFor('gpt-7-mini')).toBeUndefined();
    expect(priceFor('acme/claude-opus-4-6')).toBeUndefined();
  });
});
