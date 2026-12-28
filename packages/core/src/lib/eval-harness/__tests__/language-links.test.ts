import { reachedFrom } from '../import-graph';
import { linksOf, mentions, unitsOf } from '../language-links';

type Files = Record<string, string>;
const units = (files: Files) =>
  unitsOf(Object.entries(files).map(([file, text]) => ({ file, text })));
/** What a file declares, and the package it is in. */
const read = (files: Files, file: string) => {
  const unit = units(files).find((u) => u.file === file);
  return [unit?.home, unit?.names];
};
/** The files `from` surely uses, and those it may use as well. */
const links = (files: Files, from: string) => {
  const { sure, maybe } = linksOf(units(files));
  const uses = sure.get(from) ?? [];
  const may = [...reachedFrom({ graph: maybe, from: [from] })]
    .filter((f) => f in files && f !== from && !uses.includes(f))
    .sort();
  return { sure: uses, may };
};

describe('unitsOf: Go', () => {
  const MOD = { 'go.mod': 'module example.com/x\r\n\r\ngo 1.24\r\n' };
  const ASK = 'ask/ask.go';
  it('reads what a file declares, not what a comment or a string says', () => {
    const text =
      'package ask\n\n// func Old() {}\n/*\nfunc Older() {}\n*/\nvar help = `\nfunc Fake() {}\n`\n\nfunc Ask(q string) string { return q }\n';
    const want = ['example.com/x/ask', ['help', 'Ask']];
    expect(read({ ...MOD, [ASK]: text }, ASK)).toEqual(want);
    const windows = text.replaceAll('\n', '\r\n');
    expect(read({ ...MOD, [ASK]: windows }, ASK)).toEqual(want);
  });
  it('reads groups and lists, not methods, fields or `_`', () => {
    const text =
      'package ask\n\ntype (\n\tAnswer struct {\n\t\tStatus string\n\t}\n)\n\nconst (\n\tMin, Max = 1, 2\n)\n\nvar _ Asker = client{}\n\nfunc (c client) Send() {}\nfunc init() {}\nfunc main() {}\n';
    // With no go.mod, no import can be proven to lead to the folder.
    expect(read({ [ASK]: text }, ASK)).toEqual([
      './ask',
      ['Answer', 'Min', 'Max'],
    ]);
  });
  it('takes the package path from the nearest go.mod', () => {
    const files = {
      ...MOD,
      'a.go': 'package x\nfunc A() {}\n',
      'tools/go.mod': 'module example.com/tools\n',
      'tools/gen/b.go': 'package gen\nfunc B() {}\n',
      'tools/gen/b_test.go': 'package gen_test\nfunc TestB() {}\n',
    };
    expect(read(files, 'a.go')[0]).toBe('example.com/x');
    expect(read(files, 'tools/gen/b.go')[0]).toBe('example.com/tools/gen');
    // A `_test` package is another package: it has to import the first one.
    expect(read(files, 'tools/gen/b_test.go')[0]).toBe(
      'example.com/tools/gen_test'
    );
  });
  it('reads no file of a language it has no rule for', () => {
    expect(units({ 'a.lua': 'function ask() end' })).toEqual([]);
  });
});

describe('linksOf: Go', () => {
  const ASK = 'ask/ask.go';
  const TEST = 'ask/ask_test.go';
  const REPO = {
    'go.mod': 'module example.com/x\n',
    [ASK]:
      'package ask\n\ntype Asker struct{}\n\nfunc Ask(q string) {}\nfunc askOnce() {}\n',
  };
  const inPackage = (body: string) =>
    links({ ...REPO, [TEST]: `package ask\n\n${body}\n` }, TEST);
  const inWeb = (text: string) =>
    links({ ...REPO, 'web/h.go': `package web\n\n${text}\n` }, 'web/h.go');

  it.each([
    ['a call', 'func TestA(t *testing.T) { Ask("q") }'],
    ['a type', 'var a = Asker{}'],
    ['a function of the package', 'func TestA(t *testing.T) { askOnce() }'],
    ['Windows line ends', 'func TestA(t *testing.T) {\r\n\tAsk("q")\r\n}'],
  ])('follows %s in the same package', (_, body) => {
    expect(inPackage(body).sure).toEqual([ASK]);
  });
  it.each([
    ['something else', 'func TestT(t *testing.T) { Total(1) }'],
    [
      'a longer word',
      'func TestT(t *testing.T) { AskAll(); reAsk(); Askß(); äAsk() }',
    ],
    ['a comment', '// Ask("q")\n/* Ask("q") */'],
    ['a string', 'var a, b = "Ask()", `\nAsk()\n`'],
    ['a field', 'func TestT(t *testing.T) { cfg.Ask() }'],
    ['a key', 'var a = cfg{Ask: 1}'],
    ['a method of a fake', 'func (f fake) Ask(q string) {}'],
    ['a method of an interface', 'type i interface {\n\tAsk(v interface{})\n}'],
    ['a field of a struct', 'type s struct {\n\tAsk func()\n\tAsker []int\n}'],
    ['a variable', 'func TestT(t *testing.T) { askOnce, _ := f(); askOnce() }'],
  ])('is not sure about %s', (_, body) => {
    expect(inPackage(body).sure).toEqual([]);
  });
  it('is not sure when two files declare the name', () => {
    const files = {
      ...REPO,
      'ask/other.go': 'package ask\n\nfunc Ask() {}\n',
      [TEST]: 'package ask\n\nfunc TestA(t *testing.T) { Ask("q") }\n',
    };
    expect(links(files, TEST)).toEqual({
      sure: [],
      may: [ASK, 'ask/other.go'],
    });
  });
  it.each([
    ['its own name', 'import "example.com/x/ask"\nfunc H() { ask.Ask() }'],
    ['a group', 'import (\n\tq "example.com/x/ask"\n)\nfunc H() { q.Ask() }'],
    ['a dot import', 'import . "example.com/x/ask"\nfunc H() { Ask() }'],
  ])('follows an import by %s', (_, text) => {
    expect(inWeb(text).sure).toEqual([ASK]);
  });
  it.each([
    ['another module', 'import "github.com/y/ask"\nfunc H() { ask.Ask() }'],
    ['an address', 'func H() { get("example.com/x/ask"); ask.Ask() }'],
    ['an import only', 'import _ "example.com/x/ask"\nfunc H() { ask.Ask() }'],
    [
      'a variable of that name',
      'import "example.com/x/ask"\nfunc H() { ask := f(); ask.Ask() }',
    ],
  ])('is not sure about %s', (_, text) => {
    expect(inWeb(text)).toEqual({ sure: [], may: [ASK] });
  });
  it('proves no import without go.mod', () => {
    const { 'go.mod': _, ...files } = {
      ...REPO,
      'web/h.go':
        'package web\nimport "example.com/x/ask"\nfunc H() { ask.Ask() }\n',
    };
    expect(links(files, 'web/h.go')).toEqual({ sure: [], may: [ASK] });
  });
});

describe('mentions', () => {
  const says = (text: string, file = 'ask/ask.go') => {
    const [from, to] = units({
      'a/a_test.go': text,
      [file]: 'package ask\nfunc AskOnce() {}\nfunc ask_all() {}\n',
    });
    return mentions(from, to);
  };
  it('counts strings and parts of a name, not comments or longer words', () => {
    expect(says('var a = "run ./ask"')).toBe(true);
    expect(says('func TestX() { askonce() }')).toBe(true);
    expect(says('func test_ask_all() {}')).toBe(true);
    expect(says('// ask\nvar a = "task asked"')).toBe(false);
  });
  it('takes a file name with signs in it', () => {
    expect(says('var a = "c++(1"', 'ask/c++(1.go')).toBe(true);
    expect(says('var a = 2', 'ask/+.go')).toBe(false);
  });
});

/** Text that makes a careless pattern start again at every line. */
const HOSTILE: [string, string[]][] = [
  [
    'a.go',
    [
      'interface{',
      'interface{}',
      'a.',
      'Ab ',
      '"',
      'import "a"\n',
      '\n',
      ' ',
      'a',
      'a,',
      'const (\n',
      'func A\n',
      'package a\n',
    ],
  ],
];
describe.each(HOSTILE)('a hostile 1 MB %s', (file, parts) => {
  it.each(parts)('%j ends within 2 seconds', (part) => {
    const text = part.repeat(1_000_000 / part.length);
    const started = Date.now();
    links({ [file]: text }, file);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
