import { createModel, providerOf } from '../model-registry';

const UNKNOWN =
  'model-registry: cannot infer a provider for model id "mistral/x"';

describe('any vendor (local runs only)', () => {
  const originalEnv = process.env;
  let reads: string[];

  beforeEach(() => {
    reads = [];
    const env: NodeJS.ProcessEnv = {
      ...originalEnv,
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
});
