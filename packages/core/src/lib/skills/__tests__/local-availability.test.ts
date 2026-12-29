/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { fitsLocalClass } from '../local-availability';
import { parseFrontmatter } from '../safe-matter';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');

describe('fitsLocalClass', () => {
  it.each([
    ['small', 'small', true],
    ['mid', 'small', false],
    ['large', 'mid', false],
    ['mid', 'large', true],
    ['MID', 'mid', true],
    ['huge', 'small', true], // an unknown floor ranks lowest, as before
    [undefined, 'small', true],
    ['large', undefined, true], // no local class hides nothing
  ] as const)('floor %s on a %s model → %s', (floor, localClass, fits) => {
    expect(fitsLocalClass(floor, localClass)).toBe(fits);
  });
});

/** LR1 and LR3 (retro plan §8A.3.1): the class filter, checked against retro's real frontmatter. */
it('retro runs on every local model', () => {
  const { data } = parseFrontmatter(
    fs.readFileSync(path.join(REPO_ROOT, '.ai/skills/retro.md'), 'utf-8')
  );
  expect(data.targets).toContain('local');
  expect(fitsLocalClass(data.minModelClass, 'small')).toBe(true);
});
