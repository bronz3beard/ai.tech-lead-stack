import { MODELS } from '../constants';
import {
  MODEL_CATALOG,
  anthropicBaseUrl,
  catalogEntry,
  providerOf,
} from '../model-registry';
import { PRICE_PER_MTOK } from '../reflexion/pricing';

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

  it('contains every default model the app routes to', () => {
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

  it('keeps the ids that saved Project/User routing settings still reference', () => {
    // ModelRoutingSchema rejects ids missing from the catalog, so dropping one
    // of these would break saved settings until they are migrated.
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
    for (const id of [MODELS.CLAUDE, MODELS.GEMINI, MODELS.GEMINI_FALLBACK_CRITIC]) {
      expect(PRICE_PER_MTOK[id]).toBeDefined();
    }
  });
});
