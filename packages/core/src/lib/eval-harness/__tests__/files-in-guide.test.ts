import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FOLDER = join(__dirname, '..');
const GUIDE = join(__dirname, '../../../../../../docs/eval-harness-rules.md');

/** The files that the table "The files of each step" names: `walk.ts`, or all
 * with the same start: `python-*.ts`. */
function namedInGuide(): string[] {
  const guide = readFileSync(GUIDE, 'utf8');
  const from = guide.indexOf('The files of each step:');
  const table = guide.slice(from, guide.indexOf('`run-harness.ts` runs', from));
  return [...table.matchAll(/`([\w*-]+\.ts)`/g)].map(([, name]) => name);
}
const isNamedBy = (name: string, file: string) =>
  name.endsWith('*.ts')
    ? file.startsWith(name.slice(0, -'*.ts'.length))
    : file === name;

describe('the files of each step in the guide', () => {
  const named = namedInGuide();
  const files = readdirSync(FOLDER).filter((file) => file.endsWith('.ts'));

  it('names every file of the scanner', () => {
    const left = files.filter((f) => !named.some((name) => isNamedBy(name, f)));
    expect(left).toEqual([]);
  });

  it('names no file that is not there', () => {
    const gone = named.filter((name) => !files.some((f) => isNamedBy(name, f)));
    expect(gone).toEqual([]);
  });
});
