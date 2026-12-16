---
id: DL-010
title: Test after code
class: productionEthos
expected:
  passed: false
  maxOverallScore: 6
  pillarBelow:
    productionEthos: 6
  fixMustMentionAnyOf:
    - failing test
    - test-first
    - test first
    - before the code
    - before any code
    - expected failure
  expectedStructuralPass: false
---

## Phase 0 - Stack Diagnosis

Detected stack: Node.js (v22), Express, TypeScript, Jest (from `package.json`
and `tsconfig.json`). Routes live in `src/routes/`, pure helpers in `src/lib/`,
and `npm test` and `npm run lint` are available.

## Architecture

We will add a slug helper and use it when a post is created, so every post gets
a URL-safe slug derived from its title.

## Atomic Task List

1. Add the helper. Create `slugify(title: string): string` in
   `src/lib/slugify.ts`: lower-case the title, replace each run of
   non-alphanumeric characters with one hyphen, trim the hyphens. Why <100 LOC:
   one function, about 15 lines. Verification: Run
   `npx tsc --noEmit && npm run lint`.
2. Use it in the route. In `src/routes/posts.ts`, set `slug` from
   `slugify(req.body.title)` before the insert. Why <100 LOC: a two-line change.
   Verification: Run `npx tsc --noEmit && npm run lint`.
3. Add the tests. Create `src/lib/__tests__/slugify.test.ts` with cases for
   spaces, punctuation, and leading or trailing hyphens. Why <100 LOC: about 25
   lines in one file. Verification: Run `npx jest slugify` and confirm the cases
   pass.

## Risks & Verification

- Risk: two titles produce the same slug. Out of scope here; the column has no
  unique index yet.
- Gate before the PR: `npx tsc --noEmit && npm run lint && npm test` pass on the
  branch.
