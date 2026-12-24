/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { LAB_PATHS } from '@/lab-paths';

const APP = path.join(__dirname, '../..');
const isHidden = (url: string) => LAB_PATHS.some((p) => p.test(url));

const routes = fs
  .readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => /(^|\/)(page\.tsx|route\.ts)$/.test(file))
  .map((file) => ({
    file,
    inLab: file.startsWith('(lab)/'),
    // `(lab)` groups the files; it is not part of the URL.
    url: `/${path.dirname(file).replace(/^\(lab\)\//, '')}`,
  }));
const pages = routes.filter((r) => r.file.endsWith('page.tsx'));
const apis = routes.filter((r) => r.inLab && r.file.endsWith('route.ts'));

describe('lab route handlers', () => {
  it('are all wrapped in withLab, every method', () => {
    expect(apis.map((r) => r.url)).toContain('/api/settings/model-routing');
    const bare = apis.filter(({ file }) => {
      const code = fs.readFileSync(path.join(APP, file), 'utf8');
      const methods =
        code.match(/^export .*\b(GET|POST|PUT|PATCH|DELETE)\b.*$/gm) ?? [];
      return (
        methods.length === 0 ||
        methods.some((line) => !/^export const \w+ = withLab\(/.test(line))
      );
    });
    expect(bare).toEqual([]);
  });
});

describe('lab routes', () => {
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
    'lab/settings',
  ])('%s is under (lab)', (page) => {
    expect(pages.map((p) => p.file)).toContain(`(lab)/${page}/page.tsx`);
  });

  it('are all hidden while the lab is off', () => {
    const open = routes.filter((p) => p.inLab && !isHidden(p.url));
    expect(open).toEqual([]);
  });

  it('are the only routes that LAB_PATHS hides', () => {
    const outside = routes.filter((p) => !p.inLab && isHidden(p.url));
    expect(outside).toEqual([]);
  });
});
