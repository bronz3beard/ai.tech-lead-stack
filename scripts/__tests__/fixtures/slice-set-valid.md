# Slice set: Password reset

## Requirement Inventory

| #   | Requirement or touchpoint            | Exact string(s), verbatim                        | Source                       |
| --- | ------------------------------------ | ------------------------------------------------ | ---------------------------- |
| R1  | Reset request form on the login page | "Forgot your password?"                          | story: acceptance criteria 1 |
| R2  | Same confirmation for unknown emails | "If that address is registered, we sent a link." | story: business rule 2       |
| R3  | Expiry notice on the reset page      | "This link expires in 30 minutes."               | story: acceptance criteria 3 |

## Grounding gaps

- **G1** `auditLog.write`: no audit-log module found in the repository; logging the request stays out until its owner names the module.

## Slice Ledger

| Slice | Title                                             | Status  |
| ----- | ------------------------------------------------- | ------- |
| 1     | Request a password reset link from the login page | emitted |
| 2     | Show when the reset link expires                  | emitted |

# [SLICE 1/2] Request a password reset link from the login page

## Slice

- **Story:** docs/stories/password-reset.md — Password reset
- **Slice:** 1 of 2 (implementation order)
- **Covers:** R1, R2
- **Scope:** Full-stack
- **Counterpart:** N/A: full-stack
- **Depends on:** None

---

## Dark release

- **Flag required:** no
- **Removal:** N/A

## Data source

- **Source:** Real contract

---

## Definition of Ready

- [ ] GWT defined
- [ ] Every acceptance criterion paired with a test
- [ ] ≤ 2 working days (active)
- [ ] ≤ 24 files changed (est.), or up to 45 if most of them are small edits such as renames or moved files
- [ ] Testable
- [ ] Dependencies resolved

## Definition of Done

- [ ] Integrated to trunk
- [ ] Acceptance tests pass, unchanged since they first failed
- [ ] Unit tests pass
- [ ] Code reviewed
- [ ] Deployable: no incomplete behaviour is reachable
- [ ] Docs updated
- [ ] No known defects
- [ ] QA-ready: this slice alone
- [ ] Contract points: N/A

---

## Vertical slice

As a **member**, I can **request a reset link by email** [happy path].

## Acceptance criteria (GWT)

- **AC1** **Given** a registered email **When** I submit "Forgot your password?" **Then** I see "If that address is registered, we sent a link."
- **AC2** **Given** an unknown email **When** I submit the form **Then** I see the same confirmation and no email is sent

## Acceptance tests

- **AC1** `api/src/__tests__/reset-request.test.ts`: fails first because POST /auth/reset returns 404, the route does not exist yet
- **AC2** `api/src/__tests__/reset-request.test.ts`: fails first because POST /auth/reset returns 404 for an unknown email too

---

## Estimate

- **Active days:** ≤ 2 working days (hard limit)
- **Files (est.):** 12 (deep)
- **Expected lead time:** 3.5 working days (active + typical review/QA wait)
- **Confidence:** High
- **Baseline:** defaults: no merged pull requests yet

---

## Technical details

### Frontend

- **Changes:** reset form and its confirmation state
- **Contract used:** one call
  - write `requestReset` (web/src/api.ts:10), uses `ResetInput.email`

```ts
{ email: string }
```

- **Evidence:** the existing login form
  - `web/src/LoginForm.tsx :: LoginForm` (line 12)

### Backend

- **Changes:** reset endpoint
- **Contract provided:** one operation
  - write `requestReset` (api/src/routes.ts:20), extends `ResetInput.email`

```ts
{ email: string }
```

- **Schema/migration delta:** none
- **Evidence:** the existing auth service
  - `api/src/auth.ts :: AuthService` (line 30)

---

## Unconfirmed contract points

None

## Contract confirmations

Filled in by the confirming side. The implementing side then aligns its code and this slice.

N/A: no unconfirmed points

---

## Design reference

- **Design:** none provided
- **States covered:** populated, error
- **Source material:** none
- **Layout rule:** The current app layout and styling take priority. Only add or change what this slice needs.

---

## Technical prompt

_Use when handing this slice to an agent or a planning skill: copy the block below as-is._

```text
Implement "[SLICE 1/2] Request a password reset link from the login page", a slice of story docs/stories/password-reset.md.
Read the slice first. Its acceptance criteria, contract and contract confirmations are the source of truth.
Write the acceptance tests first and run them. Each must fail for the reason given under Acceptance tests before any code is written.

Goal: As a member, I can request a reset link by email.
Scope: Full-stack
Feature flag: No flag.

Target files:
- web/src/LoginForm.tsx: add the reset form

Frontend:
- Reuse LoginForm

Backend:
- Extend AuthService

Contract assumptions:
- None

Tests:
- api/src/__tests__/reset-request.test.ts (AC1, AC2): the reset request answers the same for known and unknown emails

Validation: npm run lint && npm test. All must pass.
Done when: every acceptance criterion passes and validation is green. Stop there and summarise the changes for review.
```

# [SLICE 2/2] Show when the reset link expires

## Slice

- **Story:** docs/stories/password-reset.md — Password reset
- **Slice:** 2 of 2 (implementation order)
- **Covers:** R3
- **Scope:** Frontend only
- **Counterpart:** ⚠ none found
- **Depends on:** SLICE 1

---

## Dark release

- **Flag required:** yes: `passwordResetExpiry`
- **Removal:** Flag owner removes at go-live.

## Data source

- **Source:** N/A

---

## Definition of Ready

- [ ] GWT defined
- [ ] Every acceptance criterion paired with a test
- [ ] ≤ 2 working days (active)
- [ ] ≤ 24 files changed (est.), or up to 45 if most of them are small edits such as renames or moved files
- [ ] Testable
- [ ] Dependencies resolved

## Definition of Done

- [ ] Integrated to trunk
- [ ] Acceptance tests pass, unchanged since they first failed
- [ ] Unit tests pass
- [ ] Code reviewed
- [ ] Deployable: the flag hides incomplete behaviour
- [ ] Docs updated
- [ ] No known defects
- [ ] QA-ready: only when counterpart still to be created is complete
- [ ] Contract points: every point confirmed and aligned, no `ASSUMPTION(` markers left

---

## Vertical slice

As a **member**, I can **see when my reset link expires** [happy path].

## Acceptance criteria (GWT)

- **AC1** **Given** a valid reset link **When** I open the reset page **Then** I see "This link expires in 30 minutes."

## Acceptance tests

- **AC1** `web/src/__tests__/ResetPage.test.tsx`: fails first because the page renders no expiry text

---

## Estimate

- **Active days:** ≤ 2 working days (hard limit)
- **Files (est.):** 4 (deep)
- **Expected lead time:** 2.5 working days (active + typical review/QA wait)
- **Confidence:** Medium
- **Baseline:** defaults: no merged pull requests yet

---

## Technical details

### Frontend

- **Changes:** expiry notice on the reset page, behind the flag
- **Contract used:** one read
  - read `getResetToken` (web/src/api.ts:24), uses `ResetToken.expiresAt`

```ts
{ expiresAt: string }
```

- **Evidence:** the existing reset page
  - `web/src/ResetPage.tsx :: ResetPage` (line 8)

---

## Unconfirmed contract points

- **Confirmer:** the backend developer of the reset endpoint
- **A1** `ResetToken.expiresAt`: assumed an ISO 8601 string. Confirms: Backend (⚠ none found)

## Contract confirmations

Filled in by the confirming side. The implementing side then aligns its code and this slice.

- **A1** Status: Pending · Confirmed by: not confirmed yet · Aligned in code: No

---

## Design reference

- **Design:** none provided
- **States covered:** populated, flag off
- **Source material:** none
- **Layout rule:** The current app layout and styling take priority. Only add or change what this slice needs.

---

## Technical prompt

_Use when handing this slice to an agent or a planning skill: copy the block below as-is._

```text
Implement "[SLICE 2/2] Show when the reset link expires", a slice of story docs/stories/password-reset.md.
Read the slice first. Its acceptance criteria, contract and contract confirmations are the source of truth.
Write the acceptance tests first and run them. Each must fail for the reason given under Acceptance tests before any code is written.

Goal: As a member, I can see when my reset link expires.
Scope: Frontend only: do not change backend code
Feature flag: Put all new behaviour behind `passwordResetExpiry`; with the flag off, behaviour is unchanged.

Target files:
- web/src/ResetPage.tsx: add the expiry notice

Frontend:
- Reuse ResetPage

Contract assumptions:
- A1: mark in code as ASSUMPTION(A1) and keep it in one constant or helper

Tests:
- web/src/__tests__/ResetPage.test.tsx (AC1): the expiry notice is shown

Validation: npm run lint && npm test. All must pass.
Done when: every acceptance criterion passes and validation is green. Stop there and summarise the changes for review.
```
