import type { ApiTokenScope } from '@prisma/client';

// Choices for agent tokens, shared by the server actions and the settings UI. Type-only
// imports keep @prisma/client out of the client bundle; the Record forces a label for
// every scope in the schema enum.

export const API_TOKEN_SCOPE_LABELS: Record<ApiTokenScope, string> = {
  PROJECT_SETTINGS_READ: 'Read project settings (design system path)',
  NOTIFY_DEVS: 'Notify developers on Discord',
  DESIGN_REVIEW_CREATE: 'Create design-review sessions',
  EVENTS_WRITE: 'Send usage events (every project you can access, not only this one)',
};

/** No token lives forever; 90 days is the default. */
export const API_TOKEN_EXPIRY_DAYS = [30, 90, 365] as const;
export const DEFAULT_API_TOKEN_EXPIRY_DAYS = 90;
