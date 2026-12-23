import { getOrchestratorModels, validateDistinctModels } from '../orchestrator';

describe('getOrchestratorModels (web app only)', () => {
  const originalEnv = process.env;
  afterEach(() => {
    process.env = originalEnv;
  });

  it("uses the signed-in user's choices, never a server model setting", () => {
    process.env = {
      ...originalEnv,
      MODEL_PLANNER: 'claude-opus-4-6',
      CODE_AUDIT_MODEL: 'jules',
    };
    const user = {
      requirementsModel: 'gpt-5.4',
      auditModel: 'claude-haiku-4-5',
    };

    expect(getOrchestratorModels(user as any)).toEqual({
      creatorModel: 'gpt-5.4',
      auditorModel: 'claude-haiku-4-5',
    });
  });
});

describe('validateDistinctModels', () => {
  describe('sub-pro tier (distinct-model isolation)', () => {
    it('throws if identical model is used', () => {
      expect(() =>
        validateDistinctModels(
          'claude-sonnet-4-6',
          'claude-sonnet-4-6',
          'sub-pro'
        )
      ).toThrow(/must be distinct to ensure objective code review/);
    });

    it('passes if different models from the same vendor are used', () => {
      expect(() =>
        validateDistinctModels(
          'claude-opus-4-6',
          'claude-sonnet-4-6',
          'sub-pro'
        )
      ).not.toThrow();
    });
  });

  describe('sub-max tier (distinct-vendor isolation)', () => {
    it('throws if models are from the same vendor', () => {
      expect(() =>
        validateDistinctModels(
          'claude-opus-4-6',
          'claude-sonnet-4-6',
          'sub-max'
        )
      ).toThrow(/must be from distinct AI vendors/);
    });

    it('passes if models are from different vendors', () => {
      expect(() =>
        validateDistinctModels('claude-opus-4-6', 'gpt-5.4', 'sub-max')
      ).not.toThrow();
    });
  });

  describe('anyVendor (local runs only)', () => {
    const anyVendor = { anyVendor: true };

    it('counts each vendor/model prefix as a vendor', () => {
      expect(() =>
        validateDistinctModels('mistral/x', 'groq/y', 'byo', anyVendor)
      ).not.toThrow();
      expect(() =>
        validateDistinctModels('mistral/x', 'claude-opus-4-6', 'byo', anyVendor)
      ).not.toThrow();
      expect(() =>
        validateDistinctModels('mistral/x', 'mistral/y', 'byo', anyVendor)
      ).toThrow(/must be from distinct AI vendors under the byo tier/);
    });

    it('without it, a vendor/model id is unknown, as on the audit route today', () => {
      expect(() =>
        validateDistinctModels('mistral/x', 'groq/y', 'byo')
      ).toThrow('cannot infer a provider for model id "mistral/x"');
    });
  });
});
