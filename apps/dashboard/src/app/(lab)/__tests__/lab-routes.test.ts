/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { LAB_PATHS } from '@/lab-paths';

const APP = path.join(__dirname, '../..');
const isHidden = (url: string) => LAB_PATHS.some((p) => p.test(url));

const pages = fs
  .readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => /(^|\/)page\.tsx$/.test(file))
  .map((file) => ({
    file,
    inLab: file.startsWith('(lab)/'),
    // `(lab)` groups the files; it is not part of the URL.
    url: `/${path.dirname(file).replace(/^\(lab\)\//, '')}`,
  }));

describe('lab pages', () => {
  it.each([
    'chat',
    'reflexion',
    'skills/aristotle',
    'skills/new',
    'skills/roles',
    'skills/solutioning',
    'design-review',
    'design-review/[sessionId]',
    'feature-development/discovery',
    'feature-development/in-progress',
    'feature-development/in-progress/[id]',
  ])('%s is under (lab)', (page) => {
    expect(pages.map((p) => p.file)).toContain(`(lab)/${page}/page.tsx`);
  });

  it('are all hidden while the lab is off', () => {
    const open = pages.filter((p) => p.inLab && !isHidden(p.url));
    expect(open).toEqual([]);
  });

  it('are the only pages that LAB_PATHS hides', () => {
    const outside = pages.filter((p) => !p.inLab && isHidden(p.url));
    expect(outside).toEqual([]);
  });
});
