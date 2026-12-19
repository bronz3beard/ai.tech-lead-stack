import type { ApiTokenScope } from '@prisma/client';

// Choices for agent tokens, shared by the server actions and the settings UI. Type-only
// imports keep @prisma/client out of the client bundle; the Record forces a label for
// every scope in the schema enum.

export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  PROJECT_SETTINGS_READ: 'Read project settings (design system path)',
  NOTIFY_DEVS: 'Notify developers on Discord',
  DESIGN_REVIEW_CREATE: 'Create design-review sessions',
  DESIGN_REVIEW_UPDATE: 'Read and update design-review sessions',
  EVENTS_WRITE: 'Send usage events (every project you can access, not only this one)',
};

/**
 * Scopes that are not limited to the token's project: the server checks them against
 * every project the user can access (POST /api/events). The form and the list say so.
 */
export const ALL_PROJECT_SCOPES: readonly ApiTokenScope[] = ['EVENTS_WRITE'];

export const PROJECT_HINT =
  'The token works only on this project. Send usage events is the exception: it covers every project you can access.';

export const ALL_PROJECTS_NOTE =
  'Send usage events covers every project you can access, not only the project picked above. Usage from a repository outside your projects is kept apart, not added to any project.';

/** No token lives forever; 90 days is the default. */
export const API_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;
export const DEFAULT_API_TOKEN_EXPIRY_DAYS = 90;
