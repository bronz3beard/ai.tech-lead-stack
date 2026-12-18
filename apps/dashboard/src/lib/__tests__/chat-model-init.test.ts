import { initializeModel } from '@/app/api/chat/utils';
import { createModel } from '@zenithfoundry/tech-lead-stack/ai/model-registry';
import { keyFor } from '@zenithfoundry/tech-lead-stack/ai/model-resolver';
import { MODELS } from '@/app/api/chat/constants';
import { User } from '@prisma/client';

jest.mock('@zenithfoundry/tech-lead-stack/ai/model-registry', () => ({
  createModel: jest.fn().mockReturnValue('mock-model'),
  providerOf: jest.requireActual('@zenithfoundry/tech-lead-stack/ai/model-registry').providerOf,
  catalogEntry: jest.requireActual('@zenithfoundry/tech-lead-stack/ai/model-registry').catalogEntry,
}));

jest.mock('@zenithfoundry/tech-lead-stack/ai/model-resolver', () => ({
  keyFor: jest.fn(),
  slotForModel: jest.requireActual('@zenithfoundry/tech-lead-stack/ai/model-resolver').slotForModel,
}));

jest.mock('@zenithfoundry/tech-lead-stack/crypto', () => ({
  decrypt: jest.fn((c) => c), // pass-through for test
}));

describe('initializeModel', () => {
  // The web app uses only the signed-in user's saved key and model.
  const USER_ONLY = { userConfigOnly: true };

  let mockUser: User;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUser = {
      id: 'test-user',
      preferredModel: 'gemini',
      geminiApiKey: 'test-gemini-key',
      claudeApiKey: 'test-claude-key',
      openaiApiKey: 'test-openai-key',
      julesApiKey: 'test-jules-key',
    } as any;
    
    (keyFor as jest.Mock).mockImplementation((slot) => `key-for-${slot}`);
  });

  it('initializes Gemini by default', async () => {
    mockUser.preferredModel = 'gemini';
    const model = await initializeModel(mockUser);
    expect(keyFor).toHaveBeenCalledWith('gemini', expect.objectContaining(USER_ONLY));
    expect(createModel).toHaveBeenCalledWith(MODELS.GEMINI, 'key-for-gemini', USER_ONLY);
    expect(model).toBe('mock-model');
  });

  it('initializes Claude based on preference', async () => {
    mockUser.preferredModel = 'claude';
    const model = await initializeModel(mockUser);
    expect(keyFor).toHaveBeenCalledWith('anthropic', expect.objectContaining(USER_ONLY));
    expect(createModel).toHaveBeenCalledWith(MODELS.CLAUDE, 'key-for-anthropic', USER_ONLY);
    expect(model).toBe('mock-model');
  });

  it('initializes OpenAI based on preference', async () => {
    mockUser.preferredModel = 'openai';
    const model = await initializeModel(mockUser);
    expect(keyFor).toHaveBeenCalledWith('openai', expect.objectContaining(USER_ONLY));
    expect(createModel).toHaveBeenCalledWith(MODELS.OPENAI, 'key-for-openai', USER_ONLY);
    expect(model).toBe('mock-model');
  });

  it('initializes Jules based on preference', async () => {
    mockUser.preferredModel = 'jules';
    const model = await initializeModel(mockUser);
    expect(keyFor).toHaveBeenCalledWith('jules', expect.objectContaining(USER_ONLY));
    expect(createModel).toHaveBeenCalledWith(MODELS.JULES, 'key-for-jules', USER_ONLY);
    expect(model).toBe('mock-model');
  });

  it('respects explicit modelId override', async () => {
    mockUser.preferredModel = 'gemini'; // fallback
    const model = await initializeModel(mockUser, 'claude-opus-4-6');
    expect(keyFor).toHaveBeenCalledWith('anthropic', expect.objectContaining(USER_ONLY));
    expect(createModel).toHaveBeenCalledWith('claude-opus-4-6', 'key-for-anthropic', USER_ONLY);
    expect(model).toBe('mock-model');
  });
});
