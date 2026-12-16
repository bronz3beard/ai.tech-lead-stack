/**
 * The tracker adapter turns a checked slice-set into one task description per
 * slice, through the single ClickUp formatter. It creates nothing in a tracker.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { sliceSetToTasks, type SliceIndex } from '../slice-to-clickup';

const FIXTURE = path.join(__dirname, 'fixtures', 'slice-set-valid.md');
const setText = fs.readFileSync(FIXTURE, 'utf8');
// The index comes from the check itself, so the two cannot drift apart.
const index: SliceIndex = JSON.parse(
  execFileSync(
    process.execPath,
    [path.join(__dirname, '..', 'check-slice.mjs'), '--json', FIXTURE],
    { encoding: 'utf8' }
  )
);

describe('slice-to-clickup', () => {
  const tasks = sliceSetToTasks(index, setText);

  test('renders one description per slice, named after the slice', () => {
    expect(tasks.map((task) => task.name)).toEqual([
      '[SLICE 1/2] Request a password reset link from the login page',
      '[SLICE 2/2] Show when the reset link expires',
    ]);
    expect(tasks[0].description).toContain('- **Covers:** R1, R2');
    expect(tasks[0].description).not.toContain('# [SLICE');
    expect(tasks[1].description).not.toContain('Request a password reset');
  });

  test('tables have at most four columns', () => {
    const headers = tasks
      .flatMap((task) => task.description.split('\n'))
      .filter((line, i, all) => /^\| -/.test(all[i + 1] ?? ''));
    expect(headers).toEqual([
      '| AC | Test file | Fails first because |',
      '| AC | Test file | Fails first because |',
    ]);
    expect(tasks[1].description).toContain(
      '| AC1 | `web/src/__tests__/ResetPage.test.tsx` | the page renders no expiry text |'
    );
  });

  test('the two Definition sections are checklists', () => {
    const [ready, done] = ['Definition of Ready', 'Definition of Done'].map(
      (heading) =>
        tasks[0].description.split(`## ${heading}\n\n`)[1].split('\n\n')[0]
    );
    expect(ready.split('\n')).toHaveLength(6);
    expect(done.split('\n')).toHaveLength(9);
    for (const line of [...ready.split('\n'), ...done.split('\n')])
      expect(line).toMatch(/^- \[ \] \S/);

    const checked = sliceSetToTasks(
      index,
      setText.replace('- [ ] GWT defined', '- [x] GWT defined')
    );
    expect(checked[0].description).toContain('- [x] GWT defined');
  });

  test('rules are dropped and the technical prompt is kept word for word', () => {
    const prompt = setText.slice(
      setText.indexOf('```text\nImplement "[SLICE 1/2]'),
      setText.indexOf('# [SLICE 2/2]')
    );
    expect(tasks[0].description).toContain(prompt.trimEnd());
    expect(tasks[0].description.split('\n')).not.toContain('---');
  });

  test('the slice-set itself names no tracker', () => {
    expect(setText).not.toMatch(/clickup/i);
  });
});
