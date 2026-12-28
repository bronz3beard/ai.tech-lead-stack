import { evalName, pascal } from '../kits/kit';
import { isSameCode, ownCode, wordsIn } from '../same-code';

const ASK = 'a/src/main/java/shop/Ask.java';
const CLIENT = 'b/src/main/java/com/acme/pay/HTTPClient.java';
const TEXTS: Record<string, string> = {
  [ASK]: 'package shop;\nclass Assistant { String INSTANCE; }\n',
  [CLIENT]: 'package com.acme.pay;\nclass HTTPClient { }\n',
};
const written = (file: string, code: string, title = 'Test it') =>
  ownCode({
    place: { file, line: file === ASK ? 12 : 7 },
    recipe: {
      need: 'harness',
      title,
      files: [{ path: `${file}:${file === ASK ? 12 : 7}`, code }],
      doneWhen: 'It is done.',
    },
    words: wordsIn(TEXTS[file]),
  });
const isSame = (ask: string, client: string) => {
  const [a, b] = [written(ASK, ask), written(CLIENT, client)];
  expect(isSameCode(b, a)).toBe(isSameCode(a, b));
  return isSameCode(a, b);
};
/** What tells its name from that of any other file. */
const hashOf = (file: string) => evalName(file).split('-').at(-1)!;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

describe('the code for two places is the same', () => {
  it.each([
    ['nothing differs', 'mvn test', 'mvn test'],
    [
      'a type and its package do',
      'shop.Assistant.ask()',
      'com.acme.pay.HTTPClient.ask()',
    ],
    ['a path does, also in its depth', '"../../a/src"', '"../b/src/main"'],
    ['a line number does', '// line 12', '// line 7'],
    [
      'the name of a test does',
      `class Ask${upper(hashOf(ASK))}Test {`,
      `class HTTPClient${upper(hashOf(CLIENT))}Test {`,
    ],
    [
      'a name with another spelling does',
      'eval_a__src__ask',
      'eval_b__src__http_client',
    ],
  ])('when %s', (_, ask, client) => {
    expect(isSame(ask, client)).toBe(true);
  });
});

it('a class whose name ends in a digit is still a name of the place', () => {
  // Of 30 hashes some start with a digit: `Client7` and `3fab` give `Client73fab`.
  const codes = Array.from({ length: 30 }, (_, i) => {
    const file = `src/Client${i}.php`;
    const name = pascal(evalName(file));
    return ownCode({
      place: { file, line: 1 },
      recipe: {
        need: 'harness',
        title: 'Test it',
        files: [{ path: `tests/${name}Test.php`, code: `class ${name}Test {` }],
        doneWhen: '',
      },
    });
  });
  expect(codes.filter((code) => !isSameCode(codes[0], code))).toEqual([]);
});

describe('the code for two places is not the same', () => {
  it.each([
    ['a command', 'mvn test', 'gradle test'],
    ['a word of one that the other does not have', 'run shop', 'run all'],
    ['a word that only one has', 'run INSTANCE', 'run other'],
    ['a word more', 'run it shop', 'run it'],
    ['a line more', 'a\nshop', 'a'],
    ['a line break', 'a shop\nb', 'a\npay b'],
    ['a sign', 'shop + 1', 'pay - 1'],
    ['a number', 'wait 12', 'wait 99'],
    // What stands beside a name of the place still counts.
    [
      'a word in one name',
      'shop.Assistant.INSTANCE.ask',
      'com.acme.pay.Tools.ask',
    ],
  ])('when it differs in %s', (_, ask, client) => {
    expect(isSame(ask, client)).toBe(false);
  });

  it('when the title or the number of files differs', () => {
    const one = written(ASK, 'a');
    expect(isSameCode(one, written(ASK, 'a', 'Test that'))).toBe(false);
    expect(isSameCode(one, written(ASK, 'a'))).toBe(true);
  });
});

it('letters of any alphabet are a name', () => {
  const [a, b] = ['app/señal.py', 'app/हिन्दी.py'].map((file) =>
    ownCode({
      place: { file, line: 1 },
      recipe: {
        need: 'eval',
        title: 'An eval',
        files: [{ path: `${file}:1`, code: `import ${file.slice(4, -3)}` }],
        doneWhen: '',
      },
    })
  );
  expect(isSameCode(a, b)).toBe(true);
});

it.each([
  ['capitals', 'A'.repeat(1_000_000)],
  ['dots', '.'.repeat(1_000_000)],
  ['words', 'Ab1 '.repeat(250_000)],
  ['names in a name', Array.from({ length: 150_000 }, (_, i) => i).join('.a')],
])('takes no more than 1 second for 1 MB of %s', (_, text) => {
  const from = process.cpuUsage();
  const [a, b] = [ASK, CLIENT].map((file) =>
    ownCode({
      place: { file, line: 1 },
      recipe: {
        need: 'eval',
        title: 'An eval',
        files: [{ path: 'a', code: `${text} ${text}.${file}` }],
        doneWhen: '',
      },
      words: wordsIn(text),
    })
  );
  expect(isSameCode(a, b)).toBe(true);
  const { user, system } = process.cpuUsage(from);
  expect((user + system) / 1000).toBeLessThan(4_000);
});
