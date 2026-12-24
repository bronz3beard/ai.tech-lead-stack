import { lex } from '../lex';

const code = (file: string, text: string) => lex({ file, text }).code;

describe('lex', () => {
  it('blanks comments and strings, and keeps length and lines', () => {
    const text = "a = \"x # y\"  # note\nb = '''one\ntwo'''\n";
    const out = lex({ file: 'a.py', text });
    expect(out.code).toBe(
      `a = "${' '.repeat(5)}"  ${' '.repeat(6)}\nb = '''   \n   '''\n`
    );
    expect(out.uncommented).toBe(text.replace('# note', ' '.repeat(6)));
    expect(out.strings.map((s) => s.text)).toEqual(['x # y', 'one\ntwo']);
  });

  it('ends a one-line string at its line, so a stray quote hides one line', () => {
    expect(code('a.sh', "echo don't\nrun x\n")).toContain('\nrun x\n');
  });

  it.each([
    ['a.sh', 'n=${#x}; run', 'n=${#x}; run'],
    ['a.go', 's := `a\\`; run', 's := `  `; run'],
    ['a.rs', `f('"'); run`, `f(   ); run`],
    ['a.lua', '--[[ a\nb ]] run', `${' '.repeat(6)}\n${' '.repeat(5)}run`],
    ['a.php', '# x\n// y\nrun', '   \n    \nrun'],
    ['a.js', 'x("a\\"b"); run', 'x("    "); run'],
    ['a.c', '/* open\nrun', '/* open\nrun'],
  ])('%s: %j', (file, text, expected) => {
    expect(code(file, text)).toBe(expected);
  });
});
