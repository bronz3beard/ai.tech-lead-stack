import type { User } from '@prisma/client';

import { createModel, providerOf } from '../model-registry';
import { keyFor, slotForModel } from '../model-resolver';

const UNKNOWN =
  'model-registry: cannot infer a provider for model id "mistral/x"';

describe('any vendor (local runs only)', () => {
  const originalEnv = process.env;
  let reads: string[];

  beforeEach(() => {
    reads = [];
    // A fresh environment: no real key or setting can leak in.
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: 'test',
      MISTRAL_BASE_URL: 'http://mistral.example/v1',
      MISTRAL_API_KEY: 'mistral-test-key',
    };
    process.env = new Proxy(env, {
      get(target, name: string) {
        reads.push(name);
        return target[name];
      },
    });
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('createModel sends a vendor/model id to <PROVIDER>_BASE_URL', () => {
    const model = createModel('mistral/x', 'k', {
      anyVendor: true,
    }) as unknown as {
      modelId: string;
      config: { url: (o: object) => string };
    };

    expect(model.modelId).toBe('x');
    expect(model.config.url({ path: '/chat', modelId: 'x' })).toBe(
      'http://mistral.example/v1/chat'
    );
  });

  it('createModel names the missing address and never borrows another key', () => {
    expect(() => createModel('mistral/x', ' ', { anyVendor: true })).toThrow(
      'no API key supplied'
    );
    delete process.env.MISTRAL_BASE_URL;
    expect(() => createModel('mistral/x', 'k', { anyVendor: true })).toThrow(
      'Set MISTRAL_BASE_URL'
    );
  });

  it('without the option (the web app) a vendor/model id is refused as today', () => {
    const web = { userConfigOnly: true };

    expect(() => createModel('mistral/x', 'k', web)).toThrow(UNKNOWN);
    expect(() =>
      createModel('mistral/x', 'k', { ...web, anyVendor: true })
    ).toThrow(UNKNOWN);
    expect(() => providerOf('mistral/x')).toThrow(UNKNOWN);
    expect(reads.filter((name) => name.startsWith('MISTRAL_'))).toEqual([]);
  });

  it('slotForModel and keyFor read <PROVIDER>_API_KEY for a vendor/model id', () => {
    const slot = slotForModel('mistral/x', { anyVendor: true });

    expect(slot).toBe('vendor:MISTRAL');
    expect(keyFor(slot, { anyVendor: true })).toBe('mistral-test-key');
    expect(() => keyFor(slot, {})).toThrow('local runs only');
    delete process.env.MISTRAL_API_KEY;
    expect(() => keyFor(slot, { anyVendor: true })).toThrow(
      "No API key for this model's vendor. Set MISTRAL_API_KEY in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env."
    );
  });

  it('the web path (slot, key, model) refuses a vendor/model id as today', () => {
    // Replays initializeModel in the web app's api/chat/utils.ts.
    const webCall = () => {
      const slot = slotForModel('mistral/x');
      const key = keyFor(slot, { user: {} as User, userConfigOnly: true });
      return createModel('mistral/x', key, { userConfigOnly: true });
    };

    expect(webCall).toThrow(UNKNOWN);
    expect(reads.filter((name) => name.startsWith('MISTRAL_'))).toEqual([]);
  });

  const known = ['anthropic', 'openai', 'google', 'gemini', 'jules', 'local'];
  const family = ['claude', 'gpt', 'chatgpt', 'o1', 'o9', 'Claude', 'GPT'];
  it.each([...known, ...family])(
    'refuses the vendor name %s, which the toolbox already knows',
    (vendor) => {
      // A family name gets no "drop the prefix" advice: `gpt/4o` is not `4o`.
      const says = known.includes(vendor)
        ? `already knows the vendor in "${vendor}/m". Write the full model id`
        : `"${vendor}" is a model family, not a vendor. Write the full model id, for example claude-sonnet-5-5 or o3-mini. For a model on your own computer, set LOCAL_MODEL_ENDPOINT and make LOCAL_MODEL_NAME equal to "${vendor}/m" exactly.`;

      expect(() => slotForModel(`${vendor}/m`, { anyVendor: true })).toThrow(
        says
      );
      expect(() =>
        createModel(`${vendor}/m`, 'k', { anyVendor: true })
      ).toThrow(says);
      // Without the option (the web app) nothing changes: no new message.
      expect(() => slotForModel(`${vendor}/m`)).not.toThrow(says);
      expect(() => providerOf(`${vendor}/m`)).not.toThrow(says);
    }
  );

  it.each([
    ['gemini/2.5-pro', undefined],
    ['anthropic/sonnet-5-5', undefined],
    ['anthropic/claude/sonnet', undefined], // `claude/sonnet` is refused too
    ['anthropic/claude-sonnet-5-5', 'claude-sonnet-5-5'],
  ])('for %s suggests only an id that then works', (id, suggested) => {
    const local = { anyVendor: true };
    let message = '';
    try {
      slotForModel(id, local);
    } catch (error) {
      message = (error as Error).message;
    }
    const offered = /prefix: "(.*)"\.$/.exec(message)?.[1];

    if (offered) expect(() => slotForModel(offered, local)).not.toThrow();
    expect(offered).toBe(suggested);
    expect(message).toContain(
      offered ? 'already knows the vendor' : 'with no vendor before it, for'
    );
  });

  it.each(['mistral/', '/x', '1abc/x', 'my.vendor/x', 'mistral//x'])(
    'says how to write the id for the malformed %s',
    (id) => {
      const call = () => slotForModel(id, { anyVendor: true });

      expect(call).toThrow('Write it as vendor/model');
      expect(call).toThrow('letters, digits and "-"');
      expect(() => slotForModel(id)).toThrow('cannot infer');
    }
  );

  it.each([
    ['omniroute/llama-3', 'OMNIROUTE'],
    ['o3labs/x', 'O3LABS'],
    ['gptunnel/x', 'GPTUNNEL'],
    ['text-gen/x', 'TEXT_GEN'],
    ['claudeproxy/x', 'CLAUDEPROXY'],
    ['geminiproxy/x', 'GEMINIPROXY'],
  ])(
    'sends %s to its own vendor, though the name starts like a known family',
    (id, env) => {
      const local = { anyVendor: true };

      expect(slotForModel(id, local)).toBe(`vendor:${env}`);
      expect(() => createModel(id, 'k', local)).toThrow(`Set ${env}_BASE_URL`);
      // The web app still reads the id as on main.
      expect(slotForModel(id)).not.toMatch(/^vendor:/);
      expect(slotForModel(id, { ...local, userConfigOnly: true })).toBe(
        slotForModel(id)
      );
    }
  );

  it.each(['claude_proxy/x', 'gpt.vendor/x', 'o3_labs/x', 'gemini_proxy/x'])(
    "refuses %s: the name is not a valid vendor name, so it is no one's id",
    (id) => {
      const local = { anyVendor: true };

      expect(() => slotForModel(id, local)).toThrow('is not a model id');
      expect(() => createModel(id, 'k', local)).toThrow('is not a model id');
      // The web app still reads the id as on main.
      expect(() => slotForModel(id)).not.toThrow();
    }
  );

  it('keeps ids with no vendor name, and the Google models/ form, as they were', () => {
    const local = { anyVendor: true };
    process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
    process.env.LOCAL_MODEL_NAME = 'gpt/local';

    for (const id of ['omni-x', 'o3-mini', 'text-x', 'gpt-6.1-sol']) {
      expect(slotForModel(id, local)).toBe('openai');
    }
    expect(slotForModel('models/gemini-3.8-flash', local)).toBe('gemini');
    expect(providerOf('models/gemini-3.8-flash', local)).toBe('google');
    expect(() => slotForModel('models/x', local)).toThrow('vendor/model');
    // A local model name with a slash still goes to the local endpoint.
    expect(providerOf('gpt/local', local)).toBe('local');
    expect(slotForModel('gpt/local', local)).toBe(slotForModel('gpt/local'));
    expect(slotForModel('openrouter/meta/llama-3', local)).toBe(
      'vendor:OPENROUTER'
    );
  });
});
