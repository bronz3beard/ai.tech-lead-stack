import { lex, textBlocks } from '../lex';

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

describe('textBlocks', () => {
  const blocks = (file: string, text: string) =>
    textBlocks(file, lex({ file, text })).map(({ at, end }) =>
      text.slice(at, end)
    );
  it.each([
    ['a.rb', 'a = ask(<<~EOS, 1)\n  Hi\n  EOS\nb', ['\n  Hi\n  EOS']],
    ['a.rb', 'a = <<"EOS"\nHi\nEOS.strip\n', ['\nHi\nEOS']],
    ['a.php', "$a = <<<'X'\nHi\nX;\n$b = <<<Y\n Y, 1", ['\nHi\nX', '\n Y']],
    ['a.rb', 'all <<TOTAL\na = <<~EOS\nHi\nEOS\n', ['\nHi\nEOS']],
    ['a.rb', 'EOS\n# <<EOS\nall <<EOS\nEOSX\n', []],
    ['a.go', 'a := 1 <<EOS\nEOS\n', []],
  ])('%s: %j', (file, text, want) => {
    expect(blocks(file, text)).toEqual(want);
    const windows = text.replaceAll('\n', '\r\n');
    expect(blocks(file, windows)).toEqual(
      want.map((w) => w.replaceAll('\n', '\r\n').replace(/^\r/, ''))
    );
  });
});
