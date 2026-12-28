import { unitsOf } from '../language-links';
import { mayRunOne } from '../language-singles';
import { timeOf } from './fixtures/time-of';

/** The rest is told by the projects in `whole-projects`. */
const mayRun = (text: string, isUnread = false) =>
  mayRunOne({
    language: 'ruby',
    tests: unitsOf([{ file: 'spec/a_spec.rb', text }]),
    options: [],
    files: new Set(['spec/a_spec.rb']),
    isUnread,
  });

it('asks for a filter in a file that could not be read', () => {
  expect(mayRun('fit("adds") { }\n')).toBe(false);
  expect(mayRun('fit("adds") { }\n', true)).toBe(true);
  expect(mayRun('it("adds") { }\n', true)).toBe(false);
});
it.each([
  'filter_run_when_matching :aN\n',
  'it "a", :focus, a: :focus, ',
  ', :focus',
])('stays fast on a hostile 1 MB test: %j', (part) => {
  let n = 0;
  const many = part.repeat(1_000_000 / part.length);
  const text = `filter_run :focus\n${many}`.replace(
    /(?<=:a)N/g,
    () => `${n++}`
  );
  expect(timeOf(() => mayRun(text))).toBeLessThan(4_000);
});
