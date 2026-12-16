# Quick plan: Show when the reset link expires

Input: slice 2 of the slice-set "Password reset".

## Phase 0 - Stack Diagnosis

TypeScript and React in `web/`, read from `package.json`. Component tests live
in `web/src/__tests__/`. Evidence re-checked: `web/src/ResetPage.tsx` exists.

## Architecture

- **What:** an expiry notice on the reset page. It covers row R3, "This link
  expires in 30 minutes."
- **Why:** the page already shows the token state. One more line of text, no new
  component.
- **How:** one PR batch of 2 files, behind the flag `passwordResetExpiry`.

## Atomic Task List

1. [S1] **Red (AC1).** Write `web/src/__tests__/ResetPage.test.tsx`: with the
   flag on, a valid reset link shows "This link expires in 30 minutes." Expected
   failure: the page renders no expiry text. Verification: run
   `npm test -- ResetPage`; the case fails on the missing text.
2. **Green.** In `web/src/ResetPage.tsx` show the notice behind the flag. Read
   `ResetToken.expiresAt` through one constant marked `ASSUMPTION(A1)`.
   Verification: run `npm test -- ResetPage`; AC1 passes.
3. **Close.** No edits. Verification: run `npm run lint && npm test`; the
   acceptance test from task 1 is green, unchanged since it first failed.

## Risks & Verification

- **Contract point A1** (`ResetToken.expiresAt` is an ISO 8601 string) is not
  confirmed. The slice stays behind its flag until the backend confirms.
- **The acceptance test is locked.** It is not deleted, skipped or weakened. A
  change to what it asserts is a discovery that needs approval.
