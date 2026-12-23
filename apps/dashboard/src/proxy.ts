import { default as authMiddleware } from 'next-auth/middleware';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { labEnabled } from './lab-flag';
import { LAB_AUTH_PATHS, LAB_PATHS } from './lab-paths';
import { SIGNED_IN_PATHS, isUnder } from './route-access';

/**
 * Next.js 16 Proxy layer.
 * Replaces the deprecated middleware.ts convention.
 * Runs on the Node.js runtime.
 */
export default async function proxy(
  request: NextRequest,
  event: NextFetchEvent
) {
  const { pathname } = request.nextUrl;

  // First, so a hidden page answers 404 to everyone and never a sign-in page.
  // `/__lab-off` has no route, so Next renders its not-found page with a 404.
  if (!labEnabled() && LAB_PATHS.some((pattern) => pattern.test(pathname))) {
    return NextResponse.rewrite(new URL('/__lab-off', request.url));
  }

  // The old address of /me. Existing links keep their filters.
  if (pathname === '/dashboard') {
    const url = request.nextUrl.clone();
    url.pathname = '/me';
    return NextResponse.redirect(url);
  }

  const needsSignIn = [...SIGNED_IN_PATHS, ...LAB_AUTH_PATHS].some((prefix) =>
    isUnder(pathname, prefix)
  );
  if (!needsSignIn) return NextResponse.next();

  // `any`: next-auth v4's types expect its own request type, with a token.
  return (authMiddleware as any)(request, event);
}

// Next reads the matcher at build time, so it must be a constant. It runs the
// proxy on everything except sign-in, the v1 API, Next's own files, and two APIs
// that take bodies over 10 MB: Next cuts a body off there on every path the
// proxy runs on. Those two check their own caller, as every API here does.
export const config = {
  matcher: [
    '/((?!api/auth|api/v1|api/orchestrator/sandbox/boot|api/feature-development/feedback|_next/static|_next/image|favicon.ico).*)',
  ],
};
