import { unitsOf } from '../language-links';
import { asksRealModel, mayReplace } from '../language-live';
import { timeOf } from './fixtures/time-of';

/** Whether a test takes a key from the settings of whoever runs it. */
const asks = (file: string, text: string) =>
  asksRealModel({
    units: unitsOf([{ file, text }]),
    textOf: (unit) => unit.lexed.uncommented,
    handsOwn: () => false,
  });

/** Per language, for the name of a key or for a constant: what reads it, and
 * what writes it, takes it away or has another one. */
const KEYS: Record<
  string,
  { constant: string; reads: string[]; not: string[] }
> = {
  'a_test.go': {
    constant: 'const keyName = †',
    reads: ['client := ask.New(os.Getenv(†))', 'key, ok := os.LookupEnv(†)'],
    not: ['t.Setenv(†, "test")', 'os.Unsetenv(†)'],
  },
  'ATest.java': {
    constant: 'private static final String KEY_NAME = †;',
    reads: [
      'String key = System.getenv(†);',
      '@EnabledIfEnvironmentVariable(named = †, matches = ".+")',
    ],
    not: [
      'environment.set(†, "test");',
      'withEnvironmentVariable(†, "test").execute(this::asks);',
    ],
  },
  'ATest.kt': {
    constant: 'private const val KEY_NAME = †',
    reads: ['val key = System.getenv(†)'],
    not: [
      'val key = System.getenv(†) ?: "test"',
      'every { System.getenv(†) } returns "test"',
    ],
  },
  'ATest.cs': {
    constant: 'private const string KeyName = †;',
    reads: [
      'var key = Environment.GetEnvironmentVariable(†);',
      'var key = config[†];',
    ],
    not: [
      'Environment.SetEnvironmentVariable(†, "test");',
      'config[†] = "test";',
    ],
  },
  'a_spec.rb': {
    constant: 'KEY_NAME = †',
    reads: ['key = ENV.fetch(†)', 'skip "no key" unless ENV[†]'],
    not: [
      'ENV[†] = "test"',
      'key = ENV.delete(†)',
      'key = ENV.fetch(†, "test")',
      'key = ENV.fetch(†) { "test" }',
    ],
  },
  'ATest.php': {
    constant: 'const KEY_NAME = †;',
    reads: ['$key = getenv(†);'],
    not: ['putenv(†);', "$key = $_ENV[†] ?? 'test';"],
  },
  'a_test.rs': {
    constant: 'const KEY_NAME: &str = †;',
    reads: ['let key = std::env::var(†).unwrap();'],
    not: [
      'std::env::set_var(†, "test");',
      'std::env::remove_var(†);',
      'let key = env::var(†).unwrap_or("test".into());',
    ],
  },
  'ATests.swift': {
    constant: 'private let keyName = †',
    reads: ['let key = ProcessInfo.processInfo.environment[†]'],
    not: [
      'setenv(†, "test", 1)',
      'let key = ProcessInfo.processInfo.environment[†] ?? "test"',
    ],
  },
  'a_test.dart': {
    constant: 'const keyName = †;',
    reads: [
      'final key = Platform.environment[†]!;',
      'const key = String.fromEnvironment(†);',
    ],
    not: ["final key = Platform.environment[†] ?? 'test';"],
  },
  'a_test.exs': {
    constant: '@key_name †',
    reads: ['key = System.fetch_env!(†)'],
    not: [
      'System.put_env(†, "test")',
      'System.delete_env(†)',
      'key = System.get_env(†, "test")',
    ],
  },
};
const NAMES: Record<string, string> = {
  'a_test.exs': '@key_name',
  'ATest.php': 'self::KEY_NAME',
};
const rows = (kind: 'reads' | 'not') =>
  Object.entries(KEYS).flatMap(([file, { constant, ...all }]) =>
    all[kind].flatMap((line) => {
      const php = file.endsWith('.php') ? '<?php\n' : '';
      const name = NAMES[file] ?? /(\w+)(?::[^=]*)? = /.exec(constant)![1];
      return [
        [file, `${php}${line.replace('†', () => '"OPENAI_API_KEY"')}\n`],
        [
          file,
          `${php}${constant.replace('†', () => '"OPENAI_API_KEY"')}\n${line.replace('†', () => name)}\n`,
        ],
      ];
    })
  );
it.each([
  'KEY = "a_key"\n',
  'ENV["a_key"] = "" ',
  'x "https://a" ',
  '@a_env_config',
])('stays fast on a hostile 1 MB test: %j', (part) => {
  const text = part.repeat(1_000_000 / part.length);
  const units = unitsOf([{ file: 'a_spec.rb', text }]);
  const textOf = () => text;
  const time = timeOf(() => {
    asksRealModel({ units, textOf, handsOwn: () => false });
    mayReplace(units[0]);
  });
  expect(time).toBeLessThan(4_000);
});
it.each([
  ['https://api.openai.com', true],
  ['api.anthropic.com', true],
  ['https://example.com/terms', false],
])('takes the address of a model for a replaced one: %s', (address, is) => {
  const text = `page = "${address}"\n`;
  expect(mayReplace(unitsOf([{ file: 'a_spec.rb', text }])[0])).toBe(is);
});
describe('a test that needs a key', () => {
  it.each(rows('reads'))('takes it from the settings in %s: %j', (...test) => {
    expect(asks(...(test as [string, string]))).toBe(true);
  });
  it.each(rows('not'))('has its own in %s: %j', (...test) => {
    expect(asks(...(test as [string, string]))).toBe(false);
  });
  it.each(['REPLICATE_API_TOKEN', 'OpenAI:ApiKey'])('knows %s', (name) => {
    expect(asks('a_spec.rb', `key = ENV["${name}"]\n`)).toBe(true);
  });
  it.each(['OPENAI_MODEL', 'KEYBOARD'])('knows %s for no key', (name) => {
    expect(asks('a_spec.rb', `x = ENV["${name}"]\n`)).toBe(false);
  });
  it('does not take a name that only prints for one that reads', () => {
    const text = 'KEY = "OPENAI_API_KEY"\nputs KEY\nx = ENV["MODEL"]\n';
    expect(asks('a_spec.rb', text)).toBe(false);
  });
});
