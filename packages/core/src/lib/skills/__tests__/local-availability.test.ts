/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { fitsLocalClass, isAvailableOnLocal } from '../local-availability';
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
describe('isAvailableOnLocal, on the retro skill', () => {
  const { data } = parseFrontmatter(
    fs.readFileSync(path.join(REPO_ROOT, '.ai/skills/retro.md'), 'utf-8')
  );
  const retro = { targets: data.targets, floor: data.minModelClass };

  it.each(['small', 'mid', 'large'] as const)(
    'retro is available on a %s local model',
    (localClass) => {
      expect(isAvailableOnLocal(retro, localClass)).toBe(true);
    }
  );

  it('a mid floor would hide retro on a small model', () => {
    expect(isAvailableOnLocal({ ...retro, floor: 'mid' }, 'small')).toBe(false);
  });

  it('without the local target retro would not be available locally', () => {
    const targets = retro.targets.filter((t: string) => t !== 'local');
    expect(isAvailableOnLocal({ ...retro, targets }, 'large')).toBe(false);
  });
});
