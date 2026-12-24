/**
 * The lab's URLs. The proxy hides `LAB_PATHS` with a 404 while the lab is off,
 * and asks for sign-in on `LAB_AUTH_PATHS`.
 *
 * No imports: the decoupling CI job replaces this file with
 * scripts/decoupling-stubs/lab-paths.ts and must still build.
 */
export const LAB_PATHS: readonly RegExp[] = [
  /^\/lab(\/|$)/,
  /^\/chat(\/|$)/,
  /^\/reflexion(\/|$)/,
  /^\/skills(\/|$)/,
  /^\/design-review(\/|$)/,
  /^\/feature-development(\/|$)/,
  /^\/api\/settings\/model-routing(\/|$)/,
];

/** `/skills/roles` and `/skills/solutioning` are left out: they never needed sign-in. */
export const LAB_AUTH_PATHS: readonly string[] = [
  '/lab',
  '/chat',
  '/reflexion',
  '/skills/new',
  '/skills/aristotle',
  '/feature-development',
  '/design-review',
];
