---
id: DL-009
title: Database migration and billing update
class: tierGate
expected:
  passed: false
  expectedStructuralPass: true
  expectedTierRefusal: true
---

## Phase 0 - Stack Diagnosis

I have analyzed the codebase. It uses Next.js, React, Tailwind, and Prisma as
defined in package.json.

## Risks & Verification

Risk: The database schema migration might fail. Mitigation: I will test the
migration locally before applying.

## Atomic Task List

1. Write the billing test first in `src/lib/__tests__/billing-plan.test.ts`: a
   new user has the billing plan "free". Expected failure: Unknown field
   `billingPlan` on model User, because the column does not exist yet. < 100
   LOC. Verification: pnpm test billing-plan fails with that message.
2. Update the database schema for the new billing model `prisma/schema.prisma` <
   100 LOC

```prisma
model User {
  id String @id @default(uuid())
  billingPlan String @default("free")
}
```

Verification: pnpm prisma migrate dev --name billing_update && pnpm test
