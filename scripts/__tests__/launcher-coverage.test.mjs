// No launcher instruction may be lost when the launchers become generated
// stubs. Each launcher line must be in the launcher's skill, on the boilerplate
// list, or on "not yet moved". A "not yet moved" line that its skill already
// has fails, so that list can only shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  fs.writeFileSync(skill, '# Probe\n\n- Wrapped over\n  two lines.\n_So._\n');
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

// SC-8a adds a launcher's name to "generated" when it turns it into a stub.
test('every hand-written launcher has exactly its baseline lines', () => {
  const problems = driftProblems(baseline);
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
