/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { EventV1 } from '../contract';

const DOCS = path.resolve(__dirname, '../../../../docs');
const NOW = new Date('2026-12-23T12:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const minimal = {
  eventId: '0b8e6f9e-6a4b-4c1e-9a43-3f0c1d2e4b5a',
  name: 'weekly-report',
  category: 'reporting',
  startedBy: 'person',
  status: 'ok',
};

const full = {
  ...minimal,
  occurredAt: '2026-12-23T11:59:00.000Z',
  project: 'website',
  session: 'run-42',
  status: 'error',
  error: 'The report service timed out.',
  durationMs: 4200,
  model: 'example-model',
  provider: 'example-provider',
  usage: {
    inputTokens: 1200,
    outputTokens: 300,
    cacheReadTokens: 800,
    cacheWriteTokens: 0,
    reasoningTokens: 50,
    fromProvider: true,
  },
  costUsd: 0.0123,
  costIsEstimate: false,
  environment: 'production',
  labels: { pack: 'finance', category: 'monthly', region: 'eu' },
};

const accepts = (body: unknown) => EventV1.safeParse(body).success;
const at = (offsetMs: number) =>
  new Date(NOW.getTime() + offsetMs).toISOString();
const labels = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`key_${i}`, 'value'])
  );

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('EventV1', () => {
  it('accepts a minimal body and a full one, unchanged', () => {
    expect(EventV1.parse(minimal)).toEqual(minimal);
    expect(EventV1.parse(full)).toEqual(full);
  });

  it.each(Object.keys(minimal))('requires %s', (field) => {
    expect(accepts({ ...minimal, [field]: undefined })).toBe(false);
  });

  it('refuses unknown keys, at the top level and inside usage', () => {
    expect(accepts({ ...minimal, extra: 1 })).toBe(false);
    expect(
      accepts({ ...minimal, usage: { inputTokens: 1, totalTokens: 1 } })
    ).toBe(false);
  });

  it('accepts a usage object with only some counts, and adds none', () => {
    const body = { ...minimal, usage: { inputTokens: 1 } };
    expect(EventV1.parse(body)).toEqual(body);
  });

  it.each([
    ['name', 120],
    ['category', 40],
    ['project', 200],
    ['session', 200],
    ['model', 120],
    ['provider', 120],
    ['environment', 40],
  ])('limits %s to 1-%i characters', (field, max) => {
    expect(accepts({ ...minimal, [field]: 'a' })).toBe(true);
    expect(accepts({ ...minimal, [field]: 'a'.repeat(max) })).toBe(true);
    expect(accepts({ ...minimal, [field]: '' })).toBe(false);
    expect(accepts({ ...minimal, [field]: 'a'.repeat(max + 1) })).toBe(false);
  });

  it('limits error to 2000 characters, and lets it be empty', () => {
    expect(accepts({ ...minimal, error: '' })).toBe(true);
    expect(accepts({ ...minimal, error: 'a'.repeat(2000) })).toBe(true);
    expect(accepts({ ...minimal, error: 'a'.repeat(2001) })).toBe(false);
  });

  // Postgres cannot store these: the event would fail again on every retry.
  it.each([
    ['the NUL character', 'a\u0000b'],
    ['half an emoji, as cutting text short can leave', 'a\ud83d'],
  ])('refuses %s in every free-text field', (_what, bad) => {
    for (const field of [
      'name',
      'project',
      'session',
      'error',
      'model',
      'provider',
    ])
      expect(accepts({ ...minimal, [field]: bad })).toBe(false);
    expect(accepts({ ...minimal, labels: { region: bad } })).toBe(false);
  });

  it('accepts line breaks and whole emoji in text', () => {
    const good = 'line one\nline two \u{1f600}';
    expect(accepts({ ...minimal, name: good, error: good })).toBe(true);
    expect(accepts({ ...minimal, labels: { region: good } })).toBe(true);
  });

  it.each(['occurredAt', 'project', 'usage', 'costUsd', 'labels'])(
    'refuses null for %s',
    (field) => {
      expect(accepts({ ...minimal, [field]: null })).toBe(false);
    }
  );

  it.each(['category', 'environment'])(
    'limits the characters in %s',
    (field) => {
      expect(accepts({ ...minimal, [field]: 'a-z_0.9' })).toBe(true);
      for (const bad of ['Upper', 'two words', 'a/b', 'line\n']) {
        expect(accepts({ ...minimal, [field]: bad })).toBe(false);
      }
    }
  );

  it.each([
    ['eventId', [minimal.eventId], ['not-a-uuid', '']],
    ['startedBy', ['person', 'agent', 'unverified'], ['user', '']],
    ['status', ['ok', 'error'], ['OK', 'failed']],
    ['costIsEstimate', [true, false], ['true']],
  ])('accepts only the listed values for %s', (field, good, bad) => {
    for (const value of good)
      expect(accepts({ ...minimal, [field]: value })).toBe(true);
    for (const value of bad)
      expect(accepts({ ...minimal, [field]: value })).toBe(false);
  });

  it.each([
    ['durationMs', 86_400_000],
    ['costUsd', 1000],
  ])('limits %s to 0-%i', (field, max) => {
    expect(accepts({ ...minimal, [field]: 0 })).toBe(true);
    expect(accepts({ ...minimal, [field]: max })).toBe(true);
    expect(accepts({ ...minimal, [field]: -0.01 })).toBe(false);
    expect(accepts({ ...minimal, [field]: -1 })).toBe(false);
    expect(accepts({ ...minimal, [field]: max + 1 })).toBe(false);
  });

  it.each([
    'inputTokens',
    'outputTokens',
    'cacheReadTokens',
    'cacheWriteTokens',
    'reasoningTokens',
  ])('limits usage.%s to whole numbers from 0 to 100 million', (field) => {
    expect(accepts({ ...minimal, usage: { [field]: 0 } })).toBe(true);
    expect(accepts({ ...minimal, usage: { [field]: 100_000_000 } })).toBe(true);
    expect(accepts({ ...minimal, usage: { [field]: -1 } })).toBe(false);
    expect(accepts({ ...minimal, usage: { [field]: 100_000_001 } })).toBe(
      false
    );
    expect(accepts({ ...minimal, usage: { [field]: 1.5 } })).toBe(false);
  });

  it('takes whole milliseconds, and fractions of a dollar', () => {
    expect(accepts({ ...minimal, durationMs: 1.5 })).toBe(false);
    expect(accepts({ ...minimal, costUsd: 0.000001 })).toBe(true);
  });

  describe('labels', () => {
    it('accepts 12 and refuses 13', () => {
      expect(accepts({ ...minimal, labels: {} })).toBe(true);
      expect(accepts({ ...minimal, labels: labels(12) })).toBe(true);
      expect(accepts({ ...minimal, labels: labels(13) })).toBe(false);
    });

    it('limits keys to 1-40 of a-z, 0-9 and _', () => {
      expect(accepts({ ...minimal, labels: { ['k'.repeat(40)]: 'v' } })).toBe(
        true
      );
      for (const key of [
        '',
        'k'.repeat(41),
        'Region',
        'my-key',
        'a.b',
        'a b',
        'line\n',
      ]) {
        expect(accepts({ ...minimal, labels: { [key]: 'v' } })).toBe(false);
      }
    });

    it('limits values to text of 1-120 characters', () => {
      expect(accepts({ ...minimal, labels: { region: 'v'.repeat(120) } })).toBe(
        true
      );
      for (const value of ['', 'v'.repeat(121), 1, null]) {
        expect(accepts({ ...minimal, labels: { region: value } })).toBe(false);
      }
    });
  });

  describe('occurredAt', () => {
    it('accepts 7 days back to 5 minutes ahead, both ends included', () => {
      expect(accepts({ ...minimal, occurredAt: at(-7 * DAY) })).toBe(true);
      expect(accepts({ ...minimal, occurredAt: at(5 * MINUTE) })).toBe(true);
      expect(accepts({ ...minimal, occurredAt: at(-7 * DAY - 1) })).toBe(false);
      expect(accepts({ ...minimal, occurredAt: at(5 * MINUTE + 1) })).toBe(
        false
      );
    });

    it('reads the clock at each parse, not when the module loads', () => {
      const body = { ...minimal, occurredAt: at(-7 * DAY) };
      expect(accepts(body)).toBe(true);
      jest.setSystemTime(NOW.getTime() + 1);
      expect(accepts(body)).toBe(false);
    });

    it('needs a time zone, as Z or an offset', () => {
      expect(
        accepts({ ...minimal, occurredAt: '2026-12-23T13:00:00+01:00' })
      ).toBe(true);
      expect(accepts({ ...minimal, occurredAt: '2026-12-23T12:00:00' })).toBe(
        false
      );
      expect(accepts({ ...minimal, occurredAt: '2026-12-23' })).toBe(false);
      expect(accepts({ ...minimal, occurredAt: NOW.getTime() })).toBe(false);
    });
  });
});

describe('the published docs', () => {
  it('ship a JSON Schema equal to the one the contract generates', () => {
    const committed = JSON.parse(
      readFileSync(path.join(DOCS, 'event-contract-v1.schema.json'), 'utf8')
    );
    expect(committed).toEqual(z.toJSONSchema(EventV1));
  });

  it('show a minimal and a full example that the contract accepts', () => {
    const doc = readFileSync(path.join(DOCS, 'event-contract-v1.md'), 'utf8');
    const examples = [...doc.matchAll(/```json\n([\s\S]*?)```/g)].map((match) =>
      JSON.parse(match[1])
    );
    expect(examples).toHaveLength(2);

    const [minimalExample, fullExample] = examples;
    // The full example carries a fixed date, so the clock is set to it.
    jest.setSystemTime(new Date(fullExample.occurredAt));
    expect(EventV1.parse(minimalExample)).toEqual(minimalExample);
    expect(EventV1.parse(fullExample)).toEqual(fullExample);

    const required = z.toJSONSchema(EventV1).required;
    expect(Object.keys(minimalExample).sort()).toEqual(
      [...(required ?? [])].sort()
    );
    expect(Object.keys(fullExample).sort()).toEqual(
      Object.keys(EventV1.shape).sort()
    );
    expect(Object.keys(fullExample.usage).sort()).toEqual(
      Object.keys(EventV1.shape.usage.unwrap().shape).sort()
    );
  });
});
