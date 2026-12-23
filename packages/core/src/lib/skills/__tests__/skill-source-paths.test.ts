import path from 'path';
import { refusedPath } from '../skill-source-paths';
import fixture from './fixtures/skill-source-paths.json';

const places: Record<string, string> = {
  '<install>': '/opt/toolbox',
  '<project>': '/work/app',
  '<home>': '/home/someone',
};
const real = (p: string) =>
  p.replace(/^<\w+>/, (token) => places[token]).replace(/\//g, path.sep);

describe('skill source paths', () => {
  it.each(fixture.cases)('$path refused: $refused', ({ path: p, refused }) => {
    const install = real('<install>');
    expect(refusedPath(real(p), install) !== null).toBe(refused);
  });
});
