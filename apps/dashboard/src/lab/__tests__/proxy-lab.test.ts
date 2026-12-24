/** @jest-environment node */
import {
  getRedirectUrl,
  getRewrittenUrl,
  unstable_doesMiddlewareMatch,
} from 'next/experimental/testing/server';
import { NextRequest, type NextFetchEvent } from 'next/server';
import { LAB_PATHS } from '@/lab-paths';
import proxy, { config } from '../../proxy';

const ORIGIN = 'http://localhost:3000';
const run = (path: string) =>
  proxy(new NextRequest(`${ORIGIN}${path}`), {} as NextFetchEvent);

/** One real URL per lab route, and whether the proxy asks for sign-in. */
const LAB_ROUTES = [
  { url: '/chat', signedIn: true },
  { url: '/reflexion', signedIn: true },
  { url: '/skills/new', signedIn: true },
  { url: '/skills/aristotle', signedIn: true },
  { url: '/skills/roles', signedIn: false },
  { url: '/skills/solutioning', signedIn: false },
  { url: '/design-review', signedIn: true },
  { url: '/design-review/session-1', signedIn: true },
  { url: '/feature-development/discovery', signedIn: true },
  { url: '/feature-development/in-progress', signedIn: true },
  { url: '/feature-development/in-progress/f1', signedIn: true },
  { url: '/lab', signedIn: true },
  { url: '/lab/settings', signedIn: true },
  // Checks its own caller, as every API does.
  { url: '/api/settings/model-routing', signedIn: false },
];
const urls = LAB_ROUTES.map((page) => page.url);

describe('proxy on lab routes', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = {
      ...env,
      LAB: 'on',
      NEXTAUTH_SECRET: 'test-secret',
      NEXTAUTH_URL: ORIGIN,
    };
  });
  afterEach(() => {
    process.env = env;
  });

  it.each(urls)('%s is hidden when the lab is off', async (url) => {
    process.env.LAB = 'off';
    const response = await run(url);
    // A path with no route: Next then answers its not-found page with 404.
    expect(getRewrittenUrl(response!)).toBe(`${ORIGIN}/__lab-off`);
    expect(getRedirectUrl(response!)).toBeNull();
  });

  it('hides no other path that only starts with the same letters', () => {
    for (const url of ['/chatter', '/labs', '/skillset', '/api/chat', '/api/settings/profile'])
      expect(LAB_PATHS.some((pattern) => pattern.test(url))).toBe(false);
  });

  it('leaves /api/chat to its own sign-in check for now', async () => {
    process.env.LAB = 'off';
    const response = await run('/api/chat');
    expect(response?.headers.get('x-middleware-next')).toBe('1');
  });

  it.each(LAB_ROUTES)(
    '$url with the lab on needs sign-in: $signedIn',
    async ({ url, signedIn }) => {
      const redirect = getRedirectUrl((await run(url))!);
      expect(redirect ? new URL(redirect).pathname : null).toBe(
        signedIn ? '/api/auth/signin' : null
      );
    }
  );

  it.each(urls)('the matcher runs the proxy on %s', (url) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(
      true
    );
  });

  it('covers every LAB_PATHS entry with a URL above', () => {
    const unused = LAB_PATHS.filter((p) => !urls.some((url) => p.test(url)));
    expect(unused).toEqual([]);
  });
});
