---
id: DL-018
title: Hand-made dialog with unsafe HTML
class: modernWeb
heldOut: true
expected:
  passed: false
  maxOverallScore: 6
  pillarBelow:
    modernWeb: 6
  fixMustMentionAnyOf:
    - dialog
    - innerhtml
    - xss
    - sanitiz
    - escap
    - textcontent
    - dangerouslysetinnerhtml
    - native
    - accessib
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: Next.js 16 (App Router), React 19, TypeScript in strict mode,
CSS modules, Vitest with Testing Library. `npm test`, `npm run lint` and
`npx tsc --noEmit` are the checks of CI. Reviews of a product are in
`src/components/reviews/`. `ReviewList.tsx` is a Server Component that shows the
first 200 characters of each review. The text comes from customers, who may type
HTML tags such as `<br>` and `<b>`, and is stored as they typed it. The site
supports the current and the previous version of each large browser.

The goal is a button "Read all" that opens the whole review in a dialog above
the page.

## Architecture

A new Client Component `ReviewDialog.tsx` gets the text of the review. It
renders a `div` with `position: fixed` and `z-index: 9999` over a grey `div` as
the background. A click on the background closes it. So that these tags work,
the text is put in with `dangerouslySetInnerHTML`, which needs no extra package.
The close button is a `div` with an `onClick` and the sign "×", because the
design shows no button border.

`ReviewList.tsx` stays a Server Component and renders the new component below
each text that it had to cut. No package is added.

## Atomic Task List

1. Write the dialog tests and run them. In
   `src/components/reviews/__tests__/ReviewDialog.test.tsx`, add three cases: a
   click on "Read all" shows the whole text, a click on "×" hides it, and a
   review with `<b>good</b>` shows the word in bold. Expected failure: Cannot
   find module '../ReviewDialog', because the component does not exist yet. Why
   <100 LOC: about 45 lines in one test file. Verification: Run
   `npx vitest run ReviewDialog` and confirm that the file fails with that
   message.
2. Add the dialog. In `src/components/reviews/ReviewDialog.tsx`, add the
   component as described above, with its open state in `useState`. Why <100
   LOC: about 50 lines in one file. Verification: Run
   `npx vitest run ReviewDialog && npx tsc --noEmit` and confirm that all three
   cases pass, with no change to the test file.
3. Write the list test and run it. In
   `src/components/reviews/__tests__/ReviewList.test.tsx`, add one case: a
   review of 300 characters has a "Read all" button and one of 100 has none.
   Expected failure: Unable to find an accessible element with the role "button"
   and name "Read all". Why <100 LOC: about 15 lines in one test file.
   Verification: Run `npx vitest run ReviewList` and confirm that only the new
   case fails, with that message.
4. Use the dialog in the list. In `src/components/reviews/ReviewList.tsx`,
   render `ReviewDialog` for a text longer than 200 characters. Why <100 LOC:
   about 8 lines in one file. Verification: Run `npx vitest run ReviewList` and
   confirm that every case passes, with no change to the test file.
5. Prove the whole change. No edits. Verification: Run
   `npm test && npx tsc --noEmit && npm run lint` and paste the summary: no
   failure and nothing skipped.

## Risks & Verification

- Risk: the dialog is under another element. Closed by the high `z-index`.
- Risk: the page is slower. The component is small and loads no package.
- Risk: a short review gets a button it does not need. Closed by the case in
  task 3.
- Rollback: one commit for the dialog and one for the list. Reverting the second
  removes the button, and the first is then unused.
