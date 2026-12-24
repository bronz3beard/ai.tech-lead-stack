import { MODELS } from '../constants';
import { keyFor, resolveModelWithSource } from '../model-resolver';

describe('model-resolver', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // A fresh environment: no real key or model setting can leak in.
    process.env = { NODE_ENV: 'test' };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it("returns source='env' for a role whose setting is set", () => {
    process.env.MODEL_PLANNER = 'claude-sonnet-4-6';

    expect(resolveModelWithSource('planner')).toEqual({
      id: 'claude-sonnet-4-6',
      source: 'env',
    });
    expect(resolveModelWithSource('auditor').source).toBe('default');
  });

  it('reads the older setting names after the current one', () => {
    process.env.CODE_AUDIT_MODEL = 'gemini';
    expect(resolveModelWithSource('auditor').id).toBe(MODELS.GEMINI);
    process.env.REFLEXION_CRITIC_MODEL = 'openai';
    expect(resolveModelWithSource('auditor').id).toBe(MODELS.OPENAI);
    process.env.MODEL_AUDITOR = 'claude-opus-4-6';
    expect(resolveModelWithSource('auditor').id).toBe('claude-opus-4-6');
  });

  it('gives each role its default when nothing is set', () => {
    const roles = ['planner', 'implementer', 'auditor', 'adjudicator'] as const;
    expect(roles.map((role) => resolveModelWithSource(role))).toEqual(
      [MODELS.GEMINI, MODELS.GEMINI, MODELS.CLAUDE, MODELS.CLAUDE].map(
        (id) => ({ id, source: 'default' })
      )
    );
  });

  it.each([
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['gemini', 'GEMINI_API_KEY'],
    ['openai', 'OPENAI_API_KEY'],
    ['jules', 'JULES_API_KEY'],
  ] as const)(
    'keyFor(%s) reads %s, and names it when it is missing',
    (slot, name) => {
      expect(() => keyFor(slot)).toThrow(`Set ${name} in the environment`);
      process.env[name] = ' key ';
      expect(keyFor(slot)).toBe('key');
    }
  );

  it('keyFor(gemini) also accepts the name the Google SDK uses', () => {
    process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'google-name';
    expect(keyFor('gemini')).toBe('google-name');
    process.env.GEMINI_API_KEY = 'own-name';
    expect(keyFor('gemini')).toBe('own-name');
  });
});
