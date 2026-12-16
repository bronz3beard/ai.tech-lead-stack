// Run: node --test scripts/__tests__/check-story.test.mjs
//
// The script is imported inside each case, so every case fails on its own
// while the script does not exist yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A complete story, wrapped the way the formatter wraps prose. */
const STORY = `# Story: Password reset

## Story

As a registered user, I want to reset my password from the login page, so that
I can get back into my account without calling support.

- **Reference:** None

## Problem

A user who forgets the password has no way back in. Support resets about 40
accounts a week by hand.

## Business rules

### Rule 1: A reset link expires after 30 minutes

- **Example:** a link requested at 10:00 is refused at 10:31.

### Rule 2: The reply never reveals whether an email is registered

- **Example:** a request for unknown@example.com gets the same confirmation as
  a request for a registered address.

## Open questions

None

## Acceptance criteria

- **AC1** Given the login page, when the user selects "Forgot your password?",
  then the reset request form opens.
- **AC2** Given an unknown email, when the form is sent, then the page shows
  "If that address is registered, we sent a link."

## Verbatim copy, enums and URLs

- "Forgot your password?"
- "If that address is registered, we sent a link."

## Design states

- Request form: empty, sending, sent, error.

## Definition of Done

### Feature-specific

- A request for an unknown email cannot be told apart from one for a known
  email.

### General

- The project's lint, type-check and test commands pass.

## Dependencies

None

## Technical notes

None

## Out of scope

- Writing the request to the audit log.
`;

/** Runs `main` with its output captured; returns the exit code and stdout. */
async function run(argv) {
  const { main } = await import(
    new URL('../check-story.mjs', import.meta.url).href
  );
  const out = [];
  const { stdout, stderr } = process;
  const writes = [stdout.write, stderr.write];
  stdout.write = (chunk) => (out.push(chunk), true);
  stderr.write = () => true;
  try {
    return { code: main(argv), out: out.join('') };
  } finally {
    [stdout.write, stderr.write] = writes;
  }
}

/** Runs the check on a story given as text. */
async function check(text) {
  const dir = mkdtempSync(join(tmpdir(), 'check-story-'));
  try {
    const file = join(dir, 'story.md');
    writeFileSync(file, text);
    return await run([file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `text` with the body under `heading` replaced; an empty `body` empties it. */
function withBody(text, heading, body) {
  const start = text.indexOf(`${heading}\n`);
  assert.ok(start >= 0, `the fixture lacks ${heading}`);
  const from = start + heading.length + 1;
  const next = text.slice(from).search(/^#{1,3} /m);
  const rest = next < 0 ? '' : text.slice(from + next);
  return `${text.slice(0, from)}\n${body ? `${body}\n\n` : ''}${rest}`;
}

/** `STORY` with one exact piece of text replaced. */
function swap(from, to) {
  assert.ok(STORY.includes(from), `the fixture lacks: ${from}`);
  return STORY.replace(from, to);
}

/** Sections that may hold the word None, but may not be removed or empty. */
const OPTIONAL = [
  '## Verbatim copy, enums and URLs',
  '## Design states',
  '### General',
  '## Technical notes',
];

test('a complete story passes the check', async () => {
  const { code, out } = await check(STORY);
  assert.equal(code, 0, out);
  assert.match(out, /^PASS/);
});

test('None is content for the sections that may have nothing', async () => {
  const story = OPTIONAL.reduce((t, h) => withBody(t, h, 'None'), STORY);
  const { code, out } = await check(story);
  assert.equal(code, 0, out);
});

test('braces inside backticks are text, not a placeholder', async () => {
  const story = swap('- "Forgot your password?"', '- `Hello {name}`');
  const { code, out } = await check(story);
  assert.equal(code, 0, out);
});

test('no story file is a usage error', async () => {
  assert.equal((await run([])).code, 2);
});

/** One gap each: [what is wrong, the story, what the one finding must name]. */
const GAPS = [
  [
    'no actor, action or benefit',
    withBody(STORY, '## Story', 'Users can reset their password.'),
    /As a/,
  ],
  ['no problem', withBody(STORY, '## Problem', ''), /## Problem/],
  [
    'a rule without an example',
    swap('- **Example:** a link requested at 10:00 is refused at 10:31.\n', ''),
    /Rule 1/,
  ],
  [
    'an open question left',
    withBody(
      STORY,
      '## Open questions',
      '- **Q1** Does a used link work twice?'
    ),
    /## Open questions/,
  ],
  [
    'a criterion that is not Given-When-Then',
    swap('Given an unknown email, when the form is sent, then the', 'The'),
    /AC2/,
  ],
  [
    'no feature-specific Definition of Done',
    withBody(STORY, '### Feature-specific', 'None'),
    /### Feature-specific/,
  ],
  [
    'dependencies not stated',
    withBody(STORY, '## Dependencies', ''),
    /## Dependencies/,
  ],
  [
    'out of scope not stated',
    withBody(STORY, '## Out of scope', ''),
    /## Out of scope/,
  ],
  [
    'a placeholder left',
    swap('without calling support', '{benefit}'),
    /\{benefit\}/,
  ],
  [
    'a template section removed',
    swap(
      '## Design states\n\n- Request form: empty, sending, sent, error.\n\n',
      ''
    ),
    /## Design states/,
  ],
  ...OPTIONAL.map((heading) => [
    `${heading} left empty`,
    withBody(STORY, heading, ''),
    new RegExp(heading),
  ]),
];

for (const [gap, story, names] of GAPS)
  test(`a story fails with exactly one finding: ${gap}`, async () => {
    const { code, out } = await check(story);
    assert.equal(code, 1, out);
    assert.match(out, /^FAIL \(1\)\n/);
    assert.match(out, names);
  });
