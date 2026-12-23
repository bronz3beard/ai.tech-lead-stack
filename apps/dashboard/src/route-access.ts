/**
 * Who may open each of the site's own routes. `route-access.test.ts` fails when
 * a route is in none of these lists, so a new one cannot become public by
 * accident. Lab routes are in lab-paths.ts instead.
 */

/** Pages the proxy sends signed-out visitors away from. */
export const SIGNED_IN_PATHS: readonly string[] = [
  '/me',
  '/settings',
  '/dashboard',
];

/** Pages anyone may open. */
export const PUBLIC_PATHS: readonly string[] = [
  '/',
  '/signin',
  '/register',
  '/t',
  '/onboarding',
];

/** APIs that check their own caller (a session or a token). */
export const SELF_AUTH_APIS: readonly string[] = [
  '/api/chat',
  '/api/design-review',
  '/api/design-review/figma-proxy',
  '/api/design-review/session/[sessionId]',
  '/api/design-review/testing-guide',
  '/api/events',
  '/api/feature-development/active-features',
  '/api/feature-development/feedback',
  '/api/feature-development/sync',
  '/api/github/repos',
  '/api/orchestrator/audit',
  '/api/orchestrator/discovery',
  '/api/orchestrator/discovery/project-bundle',
  '/api/orchestrator/generate',
  '/api/orchestrator/reflexion',
  '/api/orchestrator/reflexion/resume',
  '/api/orchestrator/sandbox/boot',
  '/api/projects',
  '/api/projects/[id]/model-routing',
  '/api/projects/[id]/settings',
  '/api/settings/api-keys',
  '/api/settings/keys-status',
  '/api/settings/profile',
  '/api/settings/project-access',
  '/api/skills/aristotle/chat',
  '/api/skills/aristotle/metrics',
  '/api/skills/aristotle/sessions',
  '/api/skills/chat',
  '/api/users/search',
];

/** True for `prefix` itself and anything below it, so `/me` never matches `/metrics`. */
export const isUnder = (pathname: string, prefix: string): boolean =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);
