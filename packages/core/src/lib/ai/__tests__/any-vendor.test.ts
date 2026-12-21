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
      'Set MISTRAL_API_KEY'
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

  it.each(['anthropic', 'openai', 'google', 'gemini', 'jules', 'local'])(
    'refuses the vendor name %s, which the toolbox already knows',
    (vendor) => {
      const says = `Write the id without the "${vendor}/" prefix`;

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

  it.each(['mistral/', '/x', '1abc/x', 'my.vendor/x', 'mistral//x'])(
    'says how to write the id for the malformed %s',
    (id) => {
      const call = () => slotForModel(id, { anyVendor: true });

      expect(call).toThrow('Write it as vendor/model');
      expect(call).toThrow('letters, digits and "-"');
      expect(() => slotForModel(id)).toThrow('cannot infer');
    }
  );
});
