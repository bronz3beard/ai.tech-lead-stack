import { authOptions } from '../auth';

describe('authOptions', () => {
  it('should have GithubProvider and CredentialsProvider configured', () => {
    expect(authOptions.providers.length).toBe(2);
    expect(authOptions.providers[0].id).toBe('github');
    expect(authOptions.providers[1].id).toBe('credentials');
  });

  it('should use jwt sessions', () => {
    expect(authOptions.session?.strategy).toBe('jwt');
  });
});

describe('sign-in time', () => {
  type JwtArgs = Parameters<NonNullable<NonNullable<typeof authOptions.callbacks>['jwt']>>[0];
  const jwt = (args: Partial<JwtArgs>) => authOptions.callbacks!.jwt!({ token: {}, ...args } as JwtArgs);

  it('is stamped on a real sign-in', async () => {
    const before = Date.now();
    const token = await jwt({ user: { id: 'u1', role: 'DEVELOPER' } as JwtArgs['user'] });

    expect(token.signedInAt).toBeGreaterThanOrEqual(before);
  });

  it('is kept, not renewed, when the session refreshes', async () => {
    const token = await jwt({ token: { id: 'u1', signedInAt: 1000 } });

    expect(token.signedInAt).toBe(1000);
  });
});
