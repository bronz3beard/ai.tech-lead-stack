// No launcher instruction may be lost when the launchers become generated
// stubs. Each launcher line must be in the launcher's skill, on the boilerplate
// list, or on "not yet moved". A "not yet moved" line that its skill already
// has fails, so that list can only shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coverageProblems,
  driftProblems,
  normalise,
} from '../launcher-lines.mjs';

test('a line is compared without its marker and with single spaces', () => {
  assert.equal(normalise('   3. **Run**   the  loop. '), '**Run** the loop.');
  assert.equal(normalise('> - quoted item'), 'quoted item');
});

test('a lost line is named, and so is a listed line that its skill has', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-coverage-'));
  const skill = path.join(dir, 'probe.md');
  fs.writeFileSync(skill, '# Probe\n\n- Wrapped over\n  two lines.\n\n_So._\n');
  const boilerplate = { 'Load {skill} for {launcher}.': 'probe' };
  const problems = (lines, waiting = []) =>
    coverageProblems({
      boilerplate,
      launchers: { zz: { skill, lines } },
      notYetMoved: { zz: waiting },
    });
  const held = 'Wrapped over two lines.';
  assert.deepEqual(problems([held, 'Load probe for zz.']), []);
  // Prettier writes `*So.*` as `_So._` in a skill; it is the same line.
  assert.deepEqual(problems(['*So.*', '**So.**']), [
    'launcher zz line "**So.**" is in no skill',
  ]);
  assert.deepEqual(problems(['Lost.'], ['Lost.']), []);
  assert.deepEqual(problems(['Lost.']), [
    'launcher zz line "Lost." is in no skill',
  ]);
  assert.deepEqual(problems([held], [held]), [
    `launcher zz line "${held}" is in its skill; take it off "not yet moved"`,
  ]);
  assert.deepEqual(problems([held], ['Gone.']), [
    'launcher zz has no baseline line "Gone."',
  ]);
  fs.rmSync(dir, { recursive: true });
});

test('a line counts only as a whole paragraph, item or code block of prose', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-coverage-'));
  const skill = path.join(dir, 'probe.md');
  const text = [
    '### Title',
    'Under the title,\\',
    'after a hard break.',
    '',
    '<!-- Hidden. -->',
    '- Whole item. And more.',
    '',
    '```text',
    'Fenced.',
    '```',
    '',
    'See `lanes/_.md`.',
    '',
    'Both `src/_.ts` and `lib/_.ts`.',
  ];
  fs.writeFileSync(skill, text.join('\n'));
  const lost = (lines) =>
    coverageProblems({
      boilerplate: {},
      launchers: { zz: { skill, lines } },
      notYetMoved: {},
    }).map((problem) => problem.match(/"(.*)"/)[1]);
  // In a comment, part of an item, part of a paragraph, prose that is only
  // in a code block, and a `*` that is not emphasis.
  const not = ['Hidden.', 'Whole item.', 'Under the title,', 'Fenced.'];
  const globs = ['See `lanes/*.md`.', 'Both `src/*.ts` and `lib/*.ts`.'];
  assert.deepEqual(lost([...not, ...globs]), [...not, ...globs]);
  const held = ['Title', 'Under the title, after a hard break.', '``` Fenced.'];
  assert.deepEqual(lost(held), []);
  fs.rmSync(dir, { recursive: true });
});

// Every launcher's lines as they were before the launchers were generated.
const baseline = JSON.parse(
  fs.readFileSync(
    new URL('./fixtures/launcher-baseline.json', import.meta.url),
    'utf8'
  )
);

test('every boilerplate entry says why no skill needs the line', () => {
  for (const [line, reason] of Object.entries(baseline.boilerplate))
    assert.ok(String(reason).trim().length > 10, `no reason for "${line}"`);
});

test('every launcher line is in its skill, boilerplate or not yet moved', () => {
  const problems = coverageProblems(baseline);
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});

const DECIDE = 'update the baseline AND decide where the line goes';

test('a launcher that differs from its baseline is named, unless generated', () => {
  const recorded = { launchers: { zz: { lines: ['Kept.', 'Cut.'] } } };
  const onDisk = { zz: { lines: ['Kept.', 'Added.'] } };
  assert.deepEqual(driftProblems({ ...recorded, generated: [] }, onDisk), [
    `launcher zz has a new line "Added.": ${DECIDE}`,
    `launcher zz lost the line "Cut.": ${DECIDE}`,
  ]);
  assert.deepEqual(
    driftProblems({ ...recorded, generated: ['zz'] }, onDisk),
    []
  );
  assert.deepEqual(driftProblems({ launchers: {}, generated: [] }, onDisk), [
    `launcher zz has a new line "Kept.": ${DECIDE}`,
    `launcher zz has a new line "Added.": ${DECIDE}`,
  ]);
});

test('a launcher is generated only when nothing of it is left to move', () => {
  const launchers = { zz: { lines: ['One.', 'Two.'] } };
  const stubbed = (waiting, generated = ['zz']) =>
    driftProblems({ launchers, generated, notYetMoved: { zz: waiting } }, {});
  assert.deepEqual(stubbed([]), []);
  assert.deepEqual(stubbed(['One.']), [
    'launcher zz cannot be stubbed until its instructions are in the skill: 1 still on "not yet moved"',
  ]);
  assert.deepEqual(stubbed([], ['zz', 'yy']), [
    'launcher yy is named in "generated" but the baseline has no such launcher',
  ]);
});

test('a repeated line and a changed order are named', () => {
  const recorded = { launchers: { zz: { lines: ['One.', 'Two.'] } } };
  const drift = (lines) =>
    driftProblems({ ...recorded, generated: [] }, { zz: { lines } });
  const moved = `launcher zz has its lines in another order or number: ${DECIDE}`;
  assert.deepEqual(drift(['One.', 'Two.']), []);
  assert.deepEqual(drift(['Two.', 'One.']), [moved]);
  assert.deepEqual(drift(['One.', 'Two.', 'Two.']), [moved]);
});

// Every launcher is now a generated stub, so no line may wait to be moved:
// a line still listed would be lost.
test('nothing is left to move and every launcher is generated', () => {
  assert.deepEqual(Object.values(baseline.notYetMoved).flat(), []);
  assert.deepEqual(baseline.generated, Object.keys(baseline.launchers));
});

// SC-8a adds a launcher's name to "generated" when it turns it into a stub.
test('every hand-written launcher has exactly its baseline lines', () => {
  const problems = driftProblems(baseline);
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});

test('the report names no line of a generated launcher', () => {
  const script = new URL('../launcher-lines.mjs', import.meta.url);
  const out = execFileSync(process.execPath, [fileURLToPath(script)], {
    encoding: 'utf8',
  });
  assert.equal(out, 'every launcher line is covered\n');
});
