import { runnerFromUser } from '../providers-user';
import { encrypt } from '../../../crypto';
import { User, Project } from '@prisma/client';

describe('runnerFromUser end-to-end model routing precedence', () => {
  const originalEnv = process.env;
  // The web path reads only keys saved on the user, encrypted as Settings saves them.
  let savedKeys: Pick<User, 'claudeApiKey' | 'geminiApiKey'>;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.MODEL_PLANNER;
    delete process.env.MODEL_AUDITOR;
    delete process.env.MODEL_ADJUDICATOR;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    process.env.ENCRYPTION_KEY = 'a'.repeat(64);
    savedKeys = {
      claudeApiKey: encrypt('user-anthropic-key'),
      geminiApiKey: encrypt('user-gemini-key'),
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('honours project settings over user settings and system defaults (confirm creator model is Opus)', () => {
    const mockUser: User = {
      id: 'user-1',
      ...savedKeys,
      settings: {
        tier: 'sub-pro',
        modelRouting: {
          planner: 'gemini-3.6-flash',
          auditor: 'claude-haiku-4-5',
        },
      },
    } as any;

    const mockProject: Project = {
      id: 'proj-1',
      settings: {
        modelRouting: {
          planner: 'claude-opus-4-6',
        },
      },
    } as any;

    const runner = runnerFromUser(mockUser, mockProject);
    expect(runner.models.creator).toBe('claude-opus-4-6');
    expect(runner.models.critic).toBe('claude-haiku-4-5');
  });

  it('ignores server model settings: the signed-in user’s saved choice wins', () => {
    process.env.MODEL_PLANNER = 'gemini-3.6-flash';
    const user = {
      id: 'user-1',
      ...savedKeys,
      settings: {
        modelRouting: {
          planner: 'claude-opus-4-6',
          auditor: 'gemini-3.6-flash',
        },
      },
    } as any as User;

    expect(runnerFromUser(user).models.creator).toBe('claude-opus-4-6');
  });

  it('never uses a server API key when the user has not saved one', () => {
    process.env.ANTHROPIC_API_KEY = 'server-anthropic-key';
    const user = {
      id: 'user-1',
      geminiApiKey: savedKeys.geminiApiKey,
      settings: {
        modelRouting: {
          planner: 'gemini-3.6-flash',
          auditor: 'claude-haiku-4-5',
        },
      },
    } as any as User;

    expect(() => runnerFromUser(user)).toThrow(
      'No Claude API key saved. Add yours in Lab settings.'
    );
  });
});
