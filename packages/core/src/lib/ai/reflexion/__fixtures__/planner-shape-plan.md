# Plan: Password reset

Input: the slice-set "Password reset" (2 slices). `check-slice` printed `PASS`.

## Phase 0 - Stack Diagnosis

- **Stack:** TypeScript. A React app in `web/` and a Node API in `api/`, read
  from `package.json` and `tsconfig.json`.
- **Conventions:** API tests live in `api/src/__tests__/`, component tests in
  `web/src/__tests__/`. Validation is `npm run lint && npm test`.
- **Flag infra:** flags are read through one helper in the web app.
- **Evidence re-checked:** `web/src/LoginForm.tsx :: LoginForm` (line 12) and
  `api/src/auth.ts :: AuthService` (line 30) exist as the slice-set states.

## Architecture

- **WHAT:** a reset request from the login page (slice 1) and an expiry notice
  on the reset page (slice 2).
- **WHY:** both extend what exists, `AuthService` and `LoginForm`. No new
  module.
- **HOW:** one PR batch per slice. Each batch deploys on its own.

| Batch | Files (n / 24) | Tasks | Branch             | Base | Beta flag             | PR status |
| ----- | -------------- | ----- | ------------------ | ---- | --------------------- | --------- |
| 1     | 5 / 24         | 1-5   | feat/reset-request | main | none                  | planned   |
| 2     | 2 / 24         | 6-8   | feat/reset-expiry  | main | `passwordResetExpiry` | planned   |

| Row | Exact string, verbatim                           | Slice | Tasks |
| --- | ------------------------------------------------ | ----- | ----- |
| R1  | "Forgot your password?"                          | S1    | 1, 4  |
| R2  | "If that address is registered, we sent a link." | S1    | 1, 3  |
| R3  | "This link expires in 30 minutes."               | S2    | 6, 7  |

## Atomic Task List

1. [S1] **Red: the reset request (AC1, AC2).** Write
   `api/src/__tests__/reset-request.test.ts` from the slice's acceptance
   criteria: a registered email gets "If that address is registered, we sent a
   link."; an unknown email gets the same answer, with no email sent. Expected
   failure: POST /auth/reset returns 404, the route does not exist yet.
   Verification: run `npm test -- reset-request`; both cases fail with that 404.
2. **Service.** Give `AuthService` in `api/src/auth.ts` a `requestReset` method
   that answers the same for a known address as for an unknown one. Its unit
   test in `api/src/__tests__/auth.test.ts` is written first. Verification: run
   `npm test -- auth`; the new cases pass.
3. **Route.** Register POST /auth/reset in `api/src/routes.ts`; it calls
   `requestReset`. Verification: run `npm test -- reset-request`; AC1 passes,
   AC2 passes.
4. **Form.** Extend `LoginForm` in `web/src/LoginForm.tsx` with the "Forgot your
   password?" form, reusing the existing fields. Its test in
   `web/src/__tests__/LoginForm.test.tsx` is written first. Verification: run
   `npm test -- LoginForm`; the confirmation text is shown after submit.
5. **Close S1.** No edits. Verification: run `npm run lint && npm test`; the
   acceptance test from task 1 is green, unchanged since it first failed.
6. [S2] **Red: the expiry notice (AC1).** Write
   `web/src/__tests__/ResetPage.test.tsx`: with the flag on, a valid reset link
   shows "This link expires in 30 minutes." Expected failure: the page renders
   no expiry text. Verification: run `npm test -- ResetPage`; the case fails on
   the missing text.
7. **Notice.** In `web/src/ResetPage.tsx` show the notice behind the flag
   `passwordResetExpiry`. Read `ResetToken.expiresAt` through one constant
   marked `ASSUMPTION(A1)`. Verification: run `npm test -- ResetPage`; AC1
   passes.
8. **Close S2.** No edits. Verification: run `npm run lint && npm test`; the
   acceptance test from task 6 is green, unchanged since it first failed.

## Risks & Verification

- **Grounding gap G1** (`auditLog.write`): no audit-log module was found.
  Logging the request stays out of this plan until its owner names the module.
- **Contract point A1** (`ResetToken.expiresAt` is an ISO 8601 string) is not
  confirmed. Slice 2 ships behind its flag and is QA-ready only when the backend
  confirms.
- **Acceptance tests are locked.** The tests from tasks 1 and 6 are not deleted,
  skipped or weakened. A change to what they assert is a discovery that needs
  approval.
- **Closing checks:** `npm run lint && npm test` is green at tasks 5 and 8.
