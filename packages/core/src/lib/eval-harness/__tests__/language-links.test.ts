import { unitsOf } from '../language-links';

type Files = Record<string, string>;
const units = (files: Files) =>
  unitsOf(Object.entries(files).map(([file, text]) => ({ file, text })));
/** What a file declares, and the package it is in. */
const read = (files: Files, file: string) => {
  const unit = units(files).find((u) => u.file === file);
  return [unit?.home, unit?.names];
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

/** Text that makes a careless pattern start again at every line. */
const HOSTILE: [string, string[]][] = [
  ['a.go', ['\n', ' ', 'a', 'a,', 'const (\n', 'func A\n', 'package a\n']],
];
describe.each(HOSTILE)('a hostile 1 MB %s', (file, parts) => {
  it.each(parts)('%j ends within 2 seconds', (part) => {
    const text = part.repeat(1_000_000 / part.length);
    const started = Date.now();
    units({ [file]: text });
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
