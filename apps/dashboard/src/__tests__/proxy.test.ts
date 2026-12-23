/** @jest-environment node */
import {
  getRedirectUrl,
  unstable_doesMiddlewareMatch,
} from 'next/experimental/testing/server';
import { NextRequest, type NextFetchEvent } from 'next/server';
import proxy, { config } from '../proxy';

const ORIGIN = 'http://localhost:3000';
const run = (
  path: string,
  init?: ConstructorParameters<typeof NextRequest>[1]
) => proxy(new NextRequest(`${ORIGIN}${path}`, init), {} as NextFetchEvent);
const runsOn = (url: string) =>
  unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

describe('proxy on the site’s own paths', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      NEXTAUTH_SECRET: 'test-secret',
      NEXTAUTH_URL: ORIGIN,
    };
  });
  afterEach(() => {
    process.env = env;
  });

  it.each(['/me', '/settings', '/settings/tokens'])(
    'sends a signed-out visitor on %s to sign in',
    async (path) => {
      const url = new URL(getRedirectUrl(await run(path)) ?? '');
      expect(url.pathname).toBe('/api/auth/signin');
      expect(url.searchParams.get('callbackUrl')).toBe(path);
    }
  );

  it('sends /dashboard to /me and keeps the filters', async () => {
    const url = getRedirectUrl(await run('/dashboard?project=alpha&view=me'));
    expect(url).toBe(`${ORIGIN}/me?project=alpha&view=me`);
  });

  // /metrics starts with "/me": a prefix check without the segment boundary
  // would ask for sign-in here.
  it.each(['/', '/signin', '/register', '/metrics'])(
    'lets %s through without sign-in',
    async (path) => {
      const response = await run(path);
      expect(response?.headers.get('x-middleware-next')).toBe('1');
    }
  );

  it('lets a Bearer POST reach the event ingest', async () => {
    const response = await run('/api/events', {
      method: 'POST',
      headers: { authorization: 'Bearer tls_x' },
    });
    expect(response?.headers.get('x-middleware-next')).toBe('1');
  });

  it.each([
    '/api/auth/session',
    '/api/v1/events',
    '/_next/static/chunks/a.js',
    '/_next/image',
    '/favicon.ico',
  ])('does not run on %s', (path) => {
    expect(runsOn(path)).toBe(false);
  });

  // Next cuts a body off at 10 MB on every path the proxy runs on. These two
  // take larger ones: a whole project, and a screenshot.
  it.each([
    '/api/orchestrator/sandbox/boot',
    '/api/feature-development/feedback',
  ])('leaves the large request bodies of %s alone', (path) => {
    expect(runsOn(path)).toBe(false);
  });

  it.each(['/', '/me', '/settings', '/api/events'])('runs on %s', (path) => {
    expect(runsOn(path)).toBe(true);
  });
});
