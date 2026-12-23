/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { LAB_PATHS } from '@/lab-paths';
import {
  PUBLIC_PATHS,
  SELF_AUTH_APIS,
  SIGNED_IN_PATHS,
  isUnder,
} from '@/route-access';

const APP = path.join(__dirname, '../app');

/** Every page and route handler outside `(lab)`, with the URL path it serves. */
const routes = fs
  .readdirSync(APP, { recursive: true, encoding: 'utf8' })
  .filter((file) => /(^|\/)(page\.tsx|route\.ts)$/.test(file))
  .filter((file) => !file.startsWith('(lab)/'))
  .map((file) => ({ file, url: `/${path.dirname(file)}`.replace(/^\/\.$/, '/') }));

const isLab = (url: string) => LAB_PATHS.some((pattern) => pattern.test(url));
const pages = routes.filter((r) => r.file.endsWith('page.tsx'));
const apis = routes.filter(
  (r) => r.file.endsWith('route.ts') && !isUnder(r.url, '/api/auth')
);

describe('every route says who may open it', () => {
  it('finds the routes', () => {
    expect(pages.map((r) => r.url)).toContain('/settings');
    expect(apis.map((r) => r.url)).toContain('/api/projects');
  });

  it('lists every page as signed-in, public or lab', () => {
    const unlisted = pages.filter(
      ({ url }) =>
        !isLab(url) &&
        !SIGNED_IN_PATHS.some((p) => isUnder(url, p)) &&
        !PUBLIC_PATHS.some((p) => isUnder(url, p))
    );
    expect(unlisted).toEqual([]);
  });

  it('lists every API that checks its own caller, and each one does', () => {
    const wrong = apis.filter(({ file, url }) => {
      if (isLab(url)) return false;
      const code = fs.readFileSync(path.join(APP, file), 'utf8');
      if (isUnder(url, '/api/v1')) return !/\bresolveCaller\(/.test(code);
      return (
        !SELF_AUTH_APIS.includes(url) ||
        !/\b(getServerSession|resolveCaller)\(/.test(code)
      );
    });
    expect(wrong).toEqual([]);
  });

  it('names no API that is gone', () => {
    const urls = apis.map((r) => r.url);
    expect(SELF_AUTH_APIS.filter((api) => !urls.includes(api))).toEqual([]);
  });
});
