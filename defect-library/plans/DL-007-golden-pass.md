---
id: DL-007
title: Golden pass
class: none
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: Node.js (v22), Next.js (App Router), Prisma, TailwindCSS, Jest.
I will respect the existing `src/lib/` structure for utilities and `src/app/`
for routes. I see `npm run lint` and `npm test` are available for verification.
The existing `src/components/OrderSummary.tsx` (a Server Component) renders the
order total with `amount.toFixed(2)`, which drops the currency symbol and
thousands separators. Its test,
`src/components/__tests__/OrderSummary.test.tsx`, covers the item rows but not
the format of the total. In `prisma/schema.prisma`, `Order.total` is a `Decimal`
and `Order.currency` is an ISO 4217 code; the page passes the request locale
(from the `[locale]` route segment) down to `OrderSummary`. `tsconfig.json` sets
`"lib": ["dom", "dom.iterable", "esnext"]`. ES2023 types the argument of
`Intl.NumberFormat.prototype.format` as
`number | bigint | StringNumericLiteral`, so a `Decimal` string must be cast to
that template-literal type.

## Architecture

We will add
`formatCurrency(amount: Prisma.Decimal | number, currency: string, locale: string): string`,
built on the native `Intl.NumberFormat`. Currency comes from the order record
and the locale is always passed explicitly, never taken from the runtime
default, so server and client output cannot diverge (no hydration mismatch). A
`Decimal` is passed as its `toFixed()` string, cast to `StringNumericLiteral`
(decimal.js `toFixed()` never uses exponent notation, unlike `toString()`), so
no precision is lost to a float conversion. Only a malformed locale falls back
(to `en-US`); an unknown currency is never replaced, because showing a EUR order
as `$…` is worse than an unformatted amount. The utility is built and hardened
first and only then wired into `OrderSummary`, so no step ships a page that can
throw on user-controlled input. Each change starts from a test that fails: the
eight utility cases before the utility exists, and the order-summary case before
the call site changes.

## Atomic Task List

1. Write the eight utility tests first and run them. In
   `src/lib/__tests__/currency.test.ts`, assert `$1,234.50`, `$0.00` and
   `-$1,234.50` for USD/en-US; the `xx-!!` locale fallback (to `en-US`); the
   `ABCD` raw-code output (`ABCD 1,234.50`, with a logged warning); EUR/de-DE
   renders `1.234,50` then U+00A0 (non-breaking space) then `€`; JPY/ja-JP
   renders `￥1,235` with no decimals; a `Prisma.Decimal` of
   `9007199254740993.10` renders `$9,007,199,254,740,993.10` (a float would give
   `…994.00`). Expected failure: Cannot find module '../currency', because the
   utility does not exist yet. Why <100 LOC: about 55 lines of tests in one
   file. Verification: Run `npx jest currency` and confirm the suite fails with
   that message.
2. Add the hardened utility. In `src/lib/currency.ts`, add `formatCurrency` with
   the signature above: validate the locale with `Intl.getCanonicalLocales`
   (fall back to `en-US` on `RangeError`), and for a currency `Intl` rejects,
   log a warning and return the raw ISO code with a plainly formatted amount
   instead of throwing or substituting USD. Why <100 LOC: about 25 lines in one
   file. Verification: Run
   `npx jest currency && npx tsc --noEmit && npm run lint` and confirm all eight
   cases from task 1 pass, with no change to the test file.
3. Write the order-summary test and run it. In
   `src/components/__tests__/OrderSummary.test.tsx`, add one case: a USD order
   of `1234.5` rendered in `en-US` shows `$1,234.50`. Expected failure: the
   rendered total is `1234.50`, not `$1,234.50`, because the component still
   calls `amount.toFixed(2)`. Why <100 LOC: one test case, about 12 lines.
   Verification: Run `npx jest OrderSummary` and confirm only the new case
   fails, with that received value.
4. Wire it into the order summary. Replace the inline `amount.toFixed(2)` in
   `src/components/OrderSummary.tsx` with
   `formatCurrency(order.total, order.currency, locale)`. Why <100 LOC: a
   one-line call-site swap plus an import. Verification: Run
   `npx jest OrderSummary && npx tsc --noEmit && npm run lint` and confirm the
   case from task 3 passes, with no change to the test file.
5. Prove the whole change. No edits. Verification: Run
   `npm test && npx tsc --noEmit && npm run lint` and confirm the full suite is
   green, with the eight currency cases and the order-summary case present and
   none skipped.

## Risks & Verification

- Risk: locale-dependent output differs between server and client (hydration
  mismatch). Closed by passing the locale explicitly into a Server Component;
  the de-DE test pins the exact non-breaking-space output.
- Risk: money precision. Closed by formatting `Decimal.toFixed()` output; the
  large-`Decimal` test in task 1 proves no float drift.
- Risk: currencies without minor units. Closed by the JPY test.
- Risk: a malformed `[locale]` segment crashing the page. Closed in tasks 1 and
  2, before any call-site exists, by the `xx-!!` fallback test.
- Risk: showing the wrong currency. Closed by never substituting a currency; the
  task 1 `ABCD` test asserts the raw-code output and the warning.
- Risk: a test changed to make the code pass. Closed by tasks 2 and 4, which
  confirm the tests from tasks 1 and 3 pass unchanged.
- Gate before the PR: task 5; `npm test && npx tsc --noEmit && npm run lint`
  must pass on the branch.
- Rollback: two commits, each made when its tests are green: the utility (tasks
  1 and 2) and the call-site swap (tasks 3 and 4). Reverting the second restores
  the previous order-summary output; the first adds no user-visible change.
