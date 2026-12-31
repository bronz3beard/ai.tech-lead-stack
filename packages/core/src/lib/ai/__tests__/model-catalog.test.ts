import { MODELS } from '../constants';
import {
  MODEL_CATALOG,
  anthropicBaseUrl,
  catalogEntry,
  createModel,
  modelLocation,
  providerOf,
} from '../model-registry';
import { PRICE_PER_MTOK } from '../reflexion/pricing';

describe('modelLocation', () => {
  const saved = process.env.LOCAL_MODEL_NAME;
  afterEach(() => {
    if (saved === undefined) delete process.env.LOCAL_MODEL_NAME;
    else process.env.LOCAL_MODEL_NAME = saved;
  });

  it.each(['claude-sonnet-5-5', 'gemini-3.8-flash', 'gpt-6.1-sol'])(
    'reads %s as a cloud model',
    (id) => {
      expect(modelLocation(id)).toBe('cloud');
    }
  );

  it.each(['gpt-finetune:7b', 'qwen3.5:4b', 'llama3.1:latest'])(
    'reads the tagged id %s as local with no local settings at all',
    (id) => {
      delete process.env.LOCAL_MODEL_NAME;

      expect(modelLocation(id)).toBe('local');
    }
  );

  it('reads the configured local model as local even without a tag', () => {
    process.env.LOCAL_MODEL_NAME = 'my-finetune';

    expect(modelLocation('my-finetune')).toBe('local');
  });

  it('reads a model served from a model server cloud tag as cloud', () => {
    expect(modelLocation('gpt-finetune:7b-cloud')).toBe('cloud');
  });

  it('does not guess for a hosted id with a bare revision or an unknown name', () => {
    expect(modelLocation('anthropic.claude-sonnet-v2:0')).toBe('unknown');
    expect(modelLocation('Cursor')).toBe('unknown');
    expect(modelLocation(undefined)).toBe('unknown');
  });

  it('does not read an id with two colons or an empty tag as local', () => {
    expect(modelLocation('a:b:c')).toBe('unknown');
    expect(modelLocation('qwen3.5:')).toBe('unknown');
  });

  it('answers at once for a very long id an editor might send', () => {
    const started = Date.now();

    expect(modelLocation(`0:${'a'.repeat(100_000)}!`)).toBe('unknown');
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('createModel', () => {
  const originalEnv = process.env;
  afterAll(() => {
    process.env = originalEnv;
  });

  it('sends calls to the addresses the settings name', () => {
    process.env = {
      ...originalEnv,
      ANTHROPIC_BASE_URL: 'http://proxy.example',
      OPENAI_BASE_URL: 'http://openai.example/v1',
      LOCAL_MODEL_ENDPOINT: 'http://models.example/v1',
      LOCAL_MODEL_NAME: 'gemma4:31b',
    };
    const { config: claude } = createModel('claude-haiku-4-5', 'k') as any;
    const { config: openai } = createModel('gpt-5.4', 'k') as any;
    const { config: local } = createModel('gemma4:31b', '') as any;

    expect(claude.baseURL).toBe('http://proxy.example/v1');
    expect(openai.url({ path: '/x' })).toBe('http://openai.example/v1/x');
    expect(local.url({ path: '/x' })).toBe('http://models.example/v1/x');
  });
});

describe('anthropicBaseUrl', () => {
  it('returns undefined when no base URL is set, so the SDK default applies', () => {
    expect(anthropicBaseUrl('')).toBeUndefined();
    expect(anthropicBaseUrl('   ')).toBeUndefined();
  });

  it('adds /v1 to a proxy URL written the way Anthropic clients expect it', () => {
    expect(anthropicBaseUrl('http://localhost:8787')).toBe(
      'http://localhost:8787/v1'
    );
    expect(anthropicBaseUrl('http://localhost:8787/')).toBe(
      'http://localhost:8787/v1'
    );
  });

  it('leaves a URL that already ends in a version path unchanged', () => {
    expect(anthropicBaseUrl('https://gateway.example.com/anthropic/v1/')).toBe(
      'https://gateway.example.com/anthropic/v1'
    );
  });
});

describe('MODEL_CATALOG', () => {
  const ids = MODEL_CATALOG.map((m) => m.id);

  it('contains every default model a role can get', () => {
    for (const id of [
      MODELS.CLAUDE,
      MODELS.OPENAI,
      MODELS.GEMINI,
      MODELS.GEMINI_FALLBACK_CRITIC,
      MODELS.JULES,
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('keeps the older ids that a setup may still name', () => {
    for (const id of [
      'claude-opus-4-6',
      'claude-sonnet-4-6',
      'claude-haiku-4-5',
      'gemini-3.1-pro-preview',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('has unique ids, so catalogEntry() resolves the right key slot', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(catalogEntry(MODELS.JULES)?.keySlot).toBe('jules');
    expect(catalogEntry(MODELS.GEMINI)?.keySlot).toBe('gemini');
  });

  it('maps every id to the provider family it declares', () => {
    for (const entry of MODEL_CATALOG) {
      expect(providerOf(entry.id)).toBe(entry.family);
    }
  });

  it('prices every catalog model explicitly instead of by family fallback', () => {
    const unpriced = ids.filter((id) => !PRICE_PER_MTOK[id]);
    expect(unpriced).toEqual([]);
  });
});

describe('reflexion budget pricing', () => {
  it('has a rate for every model the reflexion runner defaults to', () => {
    for (const id of [
      MODELS.CLAUDE,
      MODELS.GEMINI,
      MODELS.GEMINI_FALLBACK_CRITIC,
    ]) {
      expect(PRICE_PER_MTOK[id]).toBeDefined();
    }
  });
});
