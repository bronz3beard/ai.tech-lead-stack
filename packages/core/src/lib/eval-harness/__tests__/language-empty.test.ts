import { getsNothing, stopsOf } from '../language-empty';
import { unitsOf } from '../language-links';
import { codeOf } from '../language-statements';
import { ABOVE } from './fixtures/functions-above';
import { CASES } from './fixtures/language-cases';
import { LISTS } from './fixtures/lists-above';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

/** Per language: the line behind which a check stands, those that end the
 * function for an empty text, and those that go on. */
const CHECKS: Record<
  string,
  { after: string; ends: string[]; goesOn: string[] }
> = {
  Go: {
    after: 'var answer Answer\n',
    ends: [
      'if q == "" { return answer, nil }',
      'if strings.TrimSpace(q) == "" {\n  return answer, ErrEmpty\n}',
      'if len(q) == 0 {\n  return answer, ErrEmpty\n}',
      'if c == nil || q == "" {\n  return answer, ErrEmpty\n}',
      'switch q {\n case "":\n  return answer, nil\n}',
      'if !isQuestion(q) {\n  return answer, ErrEmpty\n}',
      'n, err := strconv.Atoi(q)\nif err != nil {\n  return answer, err\n}',
      'if err := v.Struct(Question{Text: q}); err != nil {\n  return answer, err\n}',
      'if q != "ping" && len(q) < 3 {\n  return answer, nil\n}',
    ],
    goesOn: [
      'if len(q) > 4000 {\n  return answer, ErrLong\n}',
      'if q == "" {\n q = "Hello"\n}',
      'if c == nil {\n  return answer, ErrClient\n}',
      'if q == "ping" {\n  return answer, nil\n}',
      'log.Println(q)',
      'body, err := json.Marshal(map[string]any{"q": q})\nif err != nil {\n  return answer, err\n}',
      'if err := enc.Encode(Body{Q: q}); err != nil {\n  return answer, err\n}',
      'if !force && q == "" {\n  return answer, nil\n}',
    ],
  },
  Java: {
    after: 'throws Exception {\n',
    ends: [
      'if (q.isEmpty()) return "";',
      'if (q == null || q.isBlank()) {\n  throw new IllegalArgumentException("q");\n}',
      'if (StringUtils.isBlank(q)) { return ""; }',
      'if (q.trim().length() == 0) return null;',
      'if (q.equals("")) return "";',
      'validate(new Question(q));',
      'if (0 == q.length()) return "";',
      'if ("".equals(q)) return "";',
      'if (MIN > q.length()) return "";',
      'if (!!q.isEmpty()) return "";',
      // It belongs to the statement that asks.
      'if (!q.isBlank())',
      'if (q != null && q.isEmpty()) return "";',
      'if (force || q.isEmpty()) return "";',
      'if (force && !q.isEmpty())',
    ],
    goesOn: [
      'if (q.length() > 4000) throw new TooLong();',
      'if (q == null) return "";',
      'if (q.isEmpty()) log.warn("no text");',
      'if (q.isEmpty()) q = "Hello";',
      'if (c == null) return "";',
      'if (q.startsWith("/")) return help();',
      'keep(new Question(q));',
      'if (null == q) return "";',
      'if (MAX < q.length()) return "";',
      'if (tokens(q) > MAX) throw new TooLong();',
      'if (MAX - tokens(q) < 0) throw new TooLong();',
      'if (!!!q.isEmpty()) return "";',
      'int n = count(q);\nif (n > MAX) throw new TooLong();',
      'if (q.isBlank())',
      'if (!force && q.isEmpty()) return "";',
      'if (force || !q.isEmpty())',
    ],
  },
  Kotlin: {
    after: 'q: String): String {\n',
    ends: [
      'if (q.isBlank()) return ""',
      'require(q.isNotBlank()) { "no text" }',
      'if (q.isNullOrEmpty()) {\n  return ""\n}',
      'check(q.isNotEmpty())',
      'if (q.length < 3) return ""',
    ],
    goesOn: [
      'if (q.length > 4000) return ""',
      'require(q.length <= 4000)',
      'if (q.isBlank()) println("no text")',
      'println(q)',
      'if (!force && q.isBlank()) return ""',
    ],
  },
  'C#': {
    after: 'string q)\n    {\n',
    ends: [
      'if (string.IsNullOrWhiteSpace(q)) return "";',
      'if (q == "") throw new ArgumentException(nameof(q));',
      'if (q is null or "")\n {\n  return "";\n}',
      'if (q.Length == 0) return "";',
      'ArgumentException.ThrowIfNullOrEmpty(q);',
    ],
    goesOn: [
      'if (q.Length > 4000) throw new TooLong();',
      'if (q is null) return "";',
      'ArgumentNullException.ThrowIfNull(c);',
      'if (string.IsNullOrEmpty(q)) q = "Hello";',
      'logger.LogInformation(q);',
      'if (!force && string.IsNullOrEmpty(q)) return "";',
    ],
  },
  Ruby: {
    after: 'def ask(client, q)\n',
    ends: [
      'return "" if q.empty?',
      'return if q.blank?',
      'raise ArgumentError, "q" if q.strip.empty?',
      'return "" unless q.present?',
      'if q.to_s.empty?\n  return ""\nend',
      'return "" if q == ""',
    ],
    goesOn: [
      'raise TooLong if q.size > 4000',
      'return "" if q.nil?',
      'return "" unless q',
      'q = "Hello" if q.empty?',
      'logger.info(q)',
      'return "" if strict && q.empty?',
    ],
  },
  PHP: {
    after: 'string $q): string\n    {\n',
    ends: [
      "if ($q === '') { return ''; }",
      "if (empty($q)) return '';",
      "if (trim($q) === '') {\n  throw new InvalidArgumentException('q');\n}",
      "if (!$q) return '';",
      'if (strlen($q) === 0) return "";',
      "if (Str::of($q)->isEmpty()) return '';",
    ],
    goesOn: [
      'if (mb_strlen($q) > 4000) throw new TooLong();',
      "if (is_null($q)) return '';",
      "if ($q === '') { $q = 'Hello'; }",
      "if ($q === 'ping') { return 'pong'; }",
      "if ($strict && $q === '') return '';",
    ],
  },
  Rust: {
    after: 'Result<String, Error> {\n',
    ends: [
      'if q.is_empty() { return Ok(String::new()); }',
      'if q.trim().is_empty() {\n  return Err(Error::Empty);\n}',
      'if q.len() < 3 { bail!("too short"); }',
      'ensure!(!q.is_empty(), "no text");',
      'if q == "" { return Ok(String::new()); }',
      'let n = q.parse::<u32>()?;',
      'let own = Question::try_from(q).map_err(Error::from)?;',
    ],
    goesOn: [
      'if q.len() > 4000 { return Err(Error::TooLong); }',
      'ensure!(q.len() <= 4000);',
      'if q.is_empty() { warn!("no text"); }',
      'println!("{}", q);',
      'let args = Args::default().content(q).build()?;',
      'let body = serde_json::to_string(&Body { q })?;',
      'if strict && q.is_empty() { return Ok(String::new()); }',
    ],
  },
  Swift: {
    after: 'async throws -> String {\n',
    ends: [
      'if q.isEmpty { return "" }',
      'guard !q.isEmpty else { throw AskError.empty }',
      'guard !q.trimmingCharacters(in: .whitespaces).isEmpty else {\n  return ""\n}',
      'guard q.count > 2 else { return "" }',
      'precondition(!q.isEmpty)',
      'let own = try Question(q)',
      'guard strict, !q.isEmpty else { return "" }',
    ],
    goesOn: [
      'guard q.count <= 4000 else { throw AskError.long }',
      'if q.count > 4000 { throw AskError.long }',
      'if q.isEmpty { print("no text") }',
      'print(q)',
      'let body = try JSONEncoder().encode(Body(text: q))',
      'if strict && q.isEmpty { return "" }',
    ],
  },
  Dart: {
    after: 'ask(String q) async {\n',
    ends: [
      "if (q.isEmpty) return '';",
      "if (q.trim().isEmpty) {\n  throw ArgumentError('q');\n}",
      "if (q == '') return '';",
      "if (q.length < 3) { return ''; }",
    ],
    goesOn: [
      'if (q.length > 4000) throw TooLong();',
      "if (q.isEmpty) print('no text');",
      "if (q == null) return '';",
      "if (q == 'ping') return 'pong';",
      "if (strict && q.isEmpty) return '';",
    ],
  },
  Elixir: {
    after: 'def ask(q) do\n',
    ends: [
      'if q == "", do: raise(ArgumentError)',
      'if String.trim(q) == "" do\n  raise ArgumentError, "q"\nend',
      'if String.length(q) == 0, do: throw(:empty)',
      'unless byte_size(q) > 0, do: raise(ArgumentError)',
    ],
    goesOn: [
      'if String.length(q) > 4000, do: raise(ArgumentError)',
      'if is_nil(q), do: raise(ArgumentError)',
      'IO.puts(q)',
      'if strict?() and q == "", do: raise(ArgumentError)',
    ],
  },
};

describe.each(Object.entries(CHECKS))(
  'a test that gives an empty text: %s',
  (name, { after, ends, goesOn }) => {
    const c = CASES[name];
    const testOf = (check: string, q: string) => {
      const [file, test] = c.test;
      const files = {
        ...c.project,
        [c.file]: c.code.replace(
          after,
          () => `${after}${check.replace(/^/gm, '    ')}\n`
        ),
        [file]: test.replace(/(["'])q\1/, `$1${q}$1`),
      };
      expect(files[c.file]).not.toBe(c.code);
      return verdictsOf({ files, file: c.file })['CL-TEST'];
    };
    it.each(ends)('is no proof when that ends the function: %s', (check) => {
      expect(testOf(check, '')).toBeUndefined();
      expect(testOf(check, 'Hello')).toBe(`present ${c.test[0]}`);
    });
    it.each(goesOn)('is one when the function goes on: %s', (check) => {
      expect(testOf(check, '')).toBe(`present ${c.test[0]}`);
    });
  }
);

describe.each(Object.entries(ABOVE))(
  'a test of a function above the call: %s',
  (_, { file, code, test: [testFile, test], more, ends, goesOn }) => {
    const testOf = (own: string, q: string) => {
      const files = {
        ...more,
        [file]: code.replace('…', () => own),
        [testFile]: test.replaceAll('…', q),
      };
      return verdictsOf({ files, file })['CL-TEST'];
    };
    it.each(Object.entries(ends))(
      'is no proof with an empty text and %s',
      (_, own) => {
        expect(testOf(own, '')).toBeUndefined();
        expect(testOf(own, 'Hello')).toBe(`present ${testFile}`);
      }
    );
    it.each(Object.entries(goesOn))(
      'is one with an empty text and %s',
      (_, own) => {
        expect(testOf(own, '')).toBe(`present ${testFile}`);
      }
    );
  }
);

describe.each(Object.entries(LISTS))(
  'a test that gives an empty list: %s',
  (_, { file, code, test: [testFile, test], more, ...own }) => {
    const testOf = (lines: string | [string, string], list: string) => {
      const [before, beside = ''] = [lines]
        .flat()
        .map((text, i) => text.replace(/^(?=.)/gm, i ? '  ' : '    '));
      const files = {
        ...more,
        [file]: code.replace('…', () => before).replace('†', () => beside),
        [testFile]: test.replace('‡', () => list),
      };
      return verdictsOf({ files, file })['CL-TEST'];
    };
    it.each(Object.entries(own.ends))('is no proof with %s', (_, lines) => {
      expect(testOf(lines, own.empty)).toBeUndefined();
      expect(testOf(lines, own.filled)).toBe(`present ${testFile}`);
    });
    it.each(Object.entries(own.goesOn))('is one with %s', (_, lines) => {
      expect(testOf(lines, own.empty)).toBe(`present ${testFile}`);
    });
  }
);

/** The largest file that is read: 200 KB. */
const fill = (part: string) => part.repeat(199_000 / part.length);
const codeFor = (file: string, text: string) => {
  const [{ lexed }] = unitsOf([{ file, text }]);
  return codeOf({ file, text: lexed.uncommented, lexed });
};
it.each([
  ['a.go', 'func ask(x string) {\n', 'if x { return }\n'],
  ['a.go', 'func ask(x string) {\n', 'if x == "" {\n'],
  ['a.go', 'func ask(x string) {\n', 'a = x\n'],
  ['a.go', 'func ask(x string) {\n', 'x && '],
  ['a.kt', 'fun ask(x: String) {\n', 'when x\n'],
  ['a.kt', 'fun ask(x: String) {\n', 'if ('],
  ['a.rb', 'def ask(x)\n', 'return x or '],
  ['a.rb', 'def ask(x)\n', 'not '],
  ['a.ex', 'def ask(x) do\n', 'def ask(x), do: 1\n'],
])('stays fast on a hostile function: %s, %j, %j', (file, head, part) => {
  const text = `${head}${fill(part)}\nq(x)\n`;
  const at = text.lastIndexOf('q(x)');
  const stops = () => stopsOf({ code: codeFor(file, text), at });
  expect(timeOf(stops)).toBeLessThan(8_000);
});
it('stays fast on a value with many members', () => {
  const text = `fun ask(x: String) {\nval y = x${'!.y'.repeat(32)} + 1\nq(x)\n}\n`;
  const code = codeFor('a.kt', text);
  const stops = () => stopsOf({ code, at: text.indexOf('q(x)') });
  expect(timeOf(stops)).toBeLessThan(2_000);
});
/** Just below the size of a function that is read. */
it.each(['!', '!(', ' ', 'not ', '- '])(
  'stays fast on a long condition: %j',
  (part) => {
    const signs = part.repeat(19_000 / part.length);
    const text = `fun ask(x: String) {\nif (${signs}x) { return }\nq(x)\n}\n`;
    const code = codeFor('a.kt', text);
    const stops = () => stopsOf({ code, at: text.indexOf('q(x)') });
    expect(timeOf(stops)).toBeLessThan(8_000);
  }
);
describe('a function that nobody can read to its end', () => {
  const stopsIn = (text: string) =>
    stopsOf({ code: codeFor('a.go', text), at: text.indexOf('q(x)') }).length;
  it('may end for each of the three kinds when it is too long', () => {
    const long = (n: number) =>
      stopsIn(`func ask(x string) {\n${'a = 1\n'.repeat(n)}q(x)\n}\n`);
    expect(long(3_000)).toBe(0);
    expect(long(4_000)).toBe(3);
  });
  it('may end when it asks one more, thousands of times', () => {
    const next = (_: unknown, i: number) =>
      `func a${i}(x string) error {\nreturn a${i + 1}(x)\n}\n`;
    const all = Array.from({ length: 4_000 }, next).join('');
    const head = 'func ask(x string) {\nif err := a0(x); err != nil {\nreturn';
    expect(stopsIn(`${head}\n}\nq(x)\n}\n${all}`)).toBe(2);
  });
});
it('stays fast on helpers of a test that ask each other again and again', () => {
  const helper = (name: string, by: string) =>
    `void ${name}(String x) {\n${`${by}(x);\n`.repeat(45)}}\n`;
  const text = `class T {\n${helper('d', 'ask')}${helper('c', 'd')}${helper('b', 'c')}${helper('a', 'b')}${'a("");\n'.repeat(45)}}\n`;
  const code = codeFor('T.java', text);
  const stops = [{ index: 0, name: 'x', names: ['x'], kind: 'text' as const }];
  const ask = () =>
    getsNothing({ code, at: text.indexOf('ask'), name: 'ask', stops });
  expect(timeOf(() => expect(ask()).toBe(true))).toBeLessThan(8_000);
});
/** One way to the call that does not end is enough, and nobody writes a
 * hundred of them in one function. */
it.each([
  ['with no check', ''],
  ['behind a check', 'if q0 == "" { return "" }\n'],
])('stays fast on a thousand calls %s', (_, check) => {
  const { file, code, project } = CASES.Go;
  const names = Array.from({ length: 10 }, (_, i) => `q${i}`);
  const calls = 'ask.Ask(c, q0)\n'.repeat(1_100);
  const files = {
    ...project,
    [file]: code,
    'web/h.go': `package web\nimport "example.com/x/ask"\nfunc H(${names.join(', ')} string) string {\n${check}${calls}}\n`,
    'web/h_test.go': `package web\nfunc TestH(t *testing.T) { check(H(${names.map(() => '""').join(', ')})) }\n`,
  };
  let test: string | undefined;
  const judge = () => {
    test = verdictsOf({ files, file })['CL-TEST'];
  };
  expect(timeOf(judge)).toBeLessThan(8_000);
  expect(test).toBe(check ? undefined : 'present web/h_test.go');
});
it('stays fast on functions that ask each other in a circle', () => {
  const { file, code, project } = CASES.Go;
  const names = Array.from({ length: 50 }, (_, i) => `q${i}`);
  const wide = Array.from({ length: 27 }, (_, i) => {
    const next = `f${(i + 1) % 27}(${names.join(', ')})`;
    const other = `f${(i * 7 + 3) % 27}(${[...names].reverse().join(', ')})`;
    return `func f${i}(${names.join(', ')} string) {\n${next}\n${other}\nask.Ask(c, q3)\n}\n`;
  });
  const files = {
    ...project,
    [file]: code,
    'web/h.go': `package web\nimport "example.com/x/ask"\n${wide.join('')}`,
    'web/h_test.go': `package web\nfunc TestF(t *testing.T) { f0(${names.map(() => '""').join(', ')}) }\n`,
  };
  const judge = () => verdictsOf({ files, file });
  expect(timeOf(judge)).toBeLessThan(10_000);
});
/** The field `x` of each case is asked. */
describe('the cases of a test', () => {
  const isNothing = (file: string, text: string) => {
    const at = text.lastIndexOf('ask(');
    const stop = { index: 0, name: 'x', names: ['x'] };
    const kinds = ['none', 'text', 'list'] as const;
    const stops = kinds.map((kind) => ({ ...stop, kind }));
    return getsNothing({ code: codeFor(file, text), at, name: 'ask', stops });
  };
  const go = (rows: string) =>
    `func TestAsk(t *testing.T) {\n\tfor _, c := range []struct {\n\t\tname string\n\t\tx    string\n\t}{${rows}} {\n\t\task(c.x)\n\t}\n\tx := T{"", "a"}\n}\n`;
  const goList = (row: string) =>
    `func TestAsk(t *testing.T) {\n\tcases := []struct{ x, name string }{\n\t\t${row},\n\t}\n\tfor _, c := range cases {\n\t\task(c.x)\n\t}\n}\n`;
  const php = (rows: string) =>
    `<?php\nfunction testAsk() {\n  foreach ([${rows}] as $c) {\n    ask($c['x']);\n  }\n}\n`;
  const kotlin = (rows: string) =>
    `fun asks() {\n  listOf(${rows}).forEach { c ->\n    ask(c.x)\n  }\n}\n`;
  const ruby = (rows: string) =>
    `describe "ask" do\n  [{ x: "a" }].each { |c| ask(c[:x]) }\n  [${rows}].each do |c|\n    ask(c[:x])\n  end\nend\n`;
  it.each([
    ['t.go', go('{"no text", ""}, {"blank", "  "}')],
    ['t.go', go('\n\t\t{"a, b", ""},\n\t\t{"blank", "  "},\n\t')],
    ['t.go', go('{name: "no text", x: ""}')],
    ['t.go', goList('{"", "no text"}')],
    ['t.go', goList('{x: "", name: "no text"}')],
    ['t.php', php("['x' => ''], ['x' => null]")],
    ['T.kt', kotlin('Case(x = ""), Case(x = " ")')],
    ['t.rb', ruby('{ x: "" }, { x: nil }')],
    ['t.rb', ruby('{ :x => "" }')],
  ])('are all empty: %s, %j', (...test) => {
    expect(isNothing(...test)).toBe(true);
  });
  it.each([
    ['t.go', go('{"no text", ""}, {"text", "a"}')],
    ['t.go', go(`${'{"no text", ""}, '.repeat(300)}{"text", "a"}`)],
    ['t.go', go('{name: "no text", x: ""}, {name: "text", x: "a"}')],
    ['t.go', go('')],
    ['t.php', php("['x' => ''], ['x' => 'a']")],
    ['T.kt', kotlin('Case(x = ""), Case(x = "a, b")')],
    ['t.rb', ruby('{ x: "" }, { x: "a" }')],
  ])('are not all empty: %s, %j', (...test) => {
    expect(isNothing(...test)).toBe(false);
  });
});
it.each([
  ['t.rb', 'for x in ['],
  ['t.rb', 'def h(x)\n ask(x)\nend\nh(x)\n'],
  ['t.rb', 'let(:x) {'],
  ['t.go', 'ask(ask('],
  ['t.go', 'x := '],
  ['t.go', '['],
  ['t.java', '@Source '],
  ['t.exs', '"" |> ask()\n'],
])('stays fast on a hostile test: %s, %j', (file, part) => {
  const text = `ask(x)\n${fill(part)}`;
  const code = codeFor(file, text);
  const names = ['x'];
  const stops = [{ index: 0, name: 'x', names, kind: 'text' as const }];
  const all = [...text.matchAll(/ask/g)].slice(0, 2_000);
  const ask = ({ index: at }: { index: number }) =>
    getsNothing({ code, at, name: 'ask', stops });
  expect(timeOf(() => all.filter(ask))).toBeLessThan(8_000);
});
it.each([
  'ask(x.x)\nx := []struct{ x string }{{""}, {x: ""}',
  'if x { x: ""\nask(x.x)\n',
])('stays fast on a 1 MB test with thousands of cases: %j', (part) => {
  const text = part.repeat(1_000_000 / part.length);
  const code = codeFor('t.go', text);
  const names = ['x'];
  const stops = [{ index: 0, name: 'x', names, kind: 'text' as const }];
  const all = [...text.matchAll(/ask/g)].slice(0, 2_000);
  const ask = ({ index: at }: { index: number }) =>
    getsNothing({ code, at, name: 'ask', stops });
  expect(timeOf(() => all.filter(ask))).toBeLessThan(10_000);
});
