/** A test ticks only when nothing can leave it before the call. */
import {
  CLEAR,
  codeOf,
  HELPED,
  NOT_CLEAR,
  NOT_HELPED,
  READS_A_SETTING,
} from './fixtures/clear-ways';
import { CASES } from './fixtures/language-cases';
import { ciText, verdictsOf } from './fixtures/verdicts-of';

const verdicts = (name: string, test: string, more = {}) => {
  const { file, test: usual, run, project } = CASES[name];
  return verdictsOf({
    files: { ...project, [file]: codeOf(name), [usual[0]]: test, ...more },
    file,
    ci: ciText([run]),
  });
};

describe('a test that surely comes to the call', () => {
  it.each(CLEAR)('%s: %s', (name, _, test) => {
    const [file] = CASES[name].test;
    const got = verdicts(name, test);
    expect(got['CL-TEST']).toBe(`present ${file}`);
    expect(got['CL-GATE']).toBe(`present ci.yml ${file}`);
  });
});

describe('a test that reads a setting, and comes to the call without it', () => {
  it.each(READS_A_SETTING)('%s: %s', (name, _, test) => {
    const [file] = CASES[name].test;
    expect(verdicts(name, test)['CL-GATE']).toBe(`present ci.yml ${file}`);
  });
});

describe('a helper in another file', () => {
  it.each(HELPED)('%s: %s', (name, _, test, more) => {
    const [file] = CASES[name].test;
    const got = verdicts(name, test, more);
    expect(got['CL-TEST']).toBe(`present ${file}`);
  });
  it.each(NOT_HELPED)('%s: %s', (name, _, test, more) => {
    const got = verdicts(name, test, more);
    expect(got).not.toHaveProperty('CL-TEST');
    expect(got['CL-GATE']).toMatch(/^unknown ci.yml /);
  });
});

describe('a test that may not come to the call', () => {
  it.each(NOT_CLEAR)('%s: %s', (name, _, test) => {
    const [file] = CASES[name].test;
    const got = verdicts(name, test);
    expect(got).not.toHaveProperty('CL-TEST');
    expect(got['CL-GATE']).toBe(`unknown ci.yml ${file}`);
  });
});

it('stays fast on hostile 1 MB tests', () => {
  const parts: Record<string, string[]> = {
    Go: [
      '{',
      '}',
      'a{\n',
      '\tif a {\n',
      'c := Ask(c)\n',
      'c.a(c, c)\n',
      'c = c.a(',
      'Ask(',
      'Ask(c); ',
      '&& Ask(c) ',
      'return ',
      'func c() { Ask(c) }\n',
      'func Test(c) { c = Ask(c) }\n',
    ],
    Kotlin: ['`a', '@Test ', 'ask(it) { it -> ', 'val a = ask(a)\n', '?: a '],
    Ruby: [
      'Asker do\n',
      ' Asker.new\n',
      'let(:a) { Asker.new }\n',
      'a.a if a\n',
    ],
    Elixir: ['Shop.Ask.ask(a) ', 'if a do\n  ', '-> ', 'test "a" do\n'],
    Swift: ['@available(macOS 15, *) ', '@available(macOS 15, *)\n', 'iOS '],
    'C#': ['[Fact]\n', 'Ask a = Ask.Go(a);\n', 'a ? Ask.Go() : ', '(a) => {'],
  };
  const slow: string[] = [];
  for (const [name, list] of Object.entries(parts))
    for (const part of list) {
      const long = part.repeat(1_000_000 / part.length);
      // Not the time on the clock: other programs may keep the machine busy.
      const started = process.cpuUsage();
      verdicts(name, `${CASES[name].test[1]}\n${long}`);
      const { user, system } = process.cpuUsage(started);
      const ms = Math.round((user + system) / 1000);
      if (ms > 16_000) slow.push(`${name} ${JSON.stringify(part)} ${ms}`);
    }
  expect(slow).toEqual([]);
}, 120_000);
