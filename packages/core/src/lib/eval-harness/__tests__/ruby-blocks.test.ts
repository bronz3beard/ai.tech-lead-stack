import { unitsOf } from '../language-links';
import { codeIn } from '../language-statements';
import { withBlocks } from '../ruby-blocks';

/** Each statement behind the one it stands in: `0> |a| puts a`. */
const read = (text: string) =>
  withBlocks(codeIn(unitsOf([{ file: 'a.rb', text }])[0])!).statements.map(
    (s) => `${s.parent < 0 ? '' : s.parent}> ${s.text}`
  );

describe('withBlocks', () => {
  it.each([
    'rows.each { |a, b| puts a }',
    'rows.each do |a, b|\n  puts a\nend',
    'rows.each { |a, b|\n  puts a\n}',
  ])('reads a block on one line like one on many: %j', (text) => {
    expect(read(text)).toEqual(['> rows.each {}', '0> |a, b| puts a']);
  });
  it('takes the blocks of a block apart', () => {
    expect(read('a { b { c }; d }.e { f }\ng')).toEqual([
      '> a {}.e {}',
      '0> b {}',
      '1> c',
      '0> d',
      '0> f',
      '> g',
    ]);
  });
  it.each(['return { q: q }', 'x = { q: q }', 'x({ q: q })', '[{ q: q }]'])(
    'keeps a hash: %s',
    (text) => {
      expect(read(text)).toEqual([`> ${text}`]);
    }
  );
});
