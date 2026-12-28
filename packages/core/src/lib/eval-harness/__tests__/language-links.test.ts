import { unitsOf } from '../language-links';

type Files = Record<string, string>;
const units = (files: Files) =>
  unitsOf(Object.entries(files).map(([file, text]) => ({ file, text })));
/** What the only file declares. */
const names = (file: string, text: string) => units({ [file]: text })[0].names;

describe('unitsOf: Go', () => {
  const ASK = 'ask/ask.go';
  it('reads what a file declares, not what a comment or a string says', () => {
    const text =
      'package ask\n\n// func Old() {}\n/*\nfunc Older() {}\n*/\nvar help = `\nfunc Fake() {}\n`\n\nfunc Ask(q string) string { return q }\n';
    const want = ['help', 'Ask'];
    expect(names(ASK, text)).toEqual(want);
    expect(names(ASK, text.replaceAll('\n', '\r\n'))).toEqual(want);
  });
  it('reads groups and lists, not methods, fields or `_`', () => {
    const text =
      'package ask\n\ntype (\n\tAnswer struct {\n\t\tStatus string\n\t}\n)\n\nconst (\n\tMin, Max = 1, 2\n)\n\nvar _ Asker = client{}\n\nfunc (c client) Send() {}\nfunc init() {}\nfunc main() {}\n';
    expect(names(ASK, text)).toEqual(['Answer', 'Min', 'Max']);
  });
  it('reads no file of a language it has no rule for', () => {
    expect(units({ 'a.lua': 'function ask() end' })).toEqual([]);
  });
});
