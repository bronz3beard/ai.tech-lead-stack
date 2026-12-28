import { unitsOf } from '../language-links';
import { onlyShows } from '../language-shown';
import { CASES } from './fixtures/language-cases';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

const unproven = (file: string) =>
  `unknown ${file}: it only shows or keeps its answers`;
/** Per language: an eval, and what prints the answer in it. */
const EVALS: Record<string, [string, string, string]> = {
  Go: [
    'package main\nimport "example.com/x/ask"\nfunc main() { … }\n',
    'ask.Ask(c, "q")',
    'fmt.Println(…)',
  ],
  Java: [
    'package evals;\nimport shop.Ask;\nclass AnswersEval { @Test void a() { …; } }\n',
    'Ask.ask(real, "q")',
    'System.out.println(…)',
  ],
  Kotlin: [
    'package evals\nimport shop.ask\nclass AnswersEval { @Test fun a() { … } }\n',
    'ask(real, "q")',
    'println(…)',
  ],
  'C#': [
    'using Shop;\npublic class AnswersEval { [Fact] public void A() { …; } }\n',
    'Ask.Go(real, "q")',
    'Console.WriteLine(…)',
  ],
  Ruby: [
    'require_relative "../lib/ask"\n…\n',
    'Asker.new.ask(real, "q")',
    'puts(…)',
  ],
  PHP: [
    '<?php\nuse Shop\\Ask;\n…;\n',
    '(new Ask())->ask($real, "q")',
    'print_r(…)',
  ],
  Rust: [
    'use my_crate::ask;\n\nfn main() { …; }\n',
    'ask::ask(&real, "q")',
    'println!("{}", …)',
  ],
  Swift: ['import App\n…\n', '_ = try await Asker().ask("q")', 'print(…)'],
  Dart: [
    "import '../lib/ask.dart';\nvoid main() { …; }\n",
    "ask('q')",
    'print(…)',
  ],
  Elixir: ['…\n', 'Shop.Ask.ask("q")', 'IO.puts(…)'],
};

/** What the script says of an eval that does this with the answer, `†`. */
const verdictOf = (name: string, does: string) => {
  const c = CASES[name];
  const [eval_, asks] = EVALS[name];
  const own = does.replace('†', () => asks.replace('_ = ', ''));
  const files = {
    ...c.project,
    [c.file]: c.code,
    [c.eval[0]]: eval_.replace('…', () => own),
  };
  return verdictsOf({ files, file: c.file })['CL-EVAL'];
};
/** What is followed further is told by the projects in `whole-projects`. */
describe.each(Object.entries(EVALS))(
  'an eval that judges nothing: %s',
  (name, [eval_, asks, prints]) => {
    const c = CASES[name];
    const judge = (does: string) => {
      const files = {
        ...c.project,
        [c.file]: c.code,
        [c.eval[0]]: eval_.replace('…', () => does),
      };
      return verdictsOf({ files, file: c.file })['CL-EVAL'];
    };
    it('is not confirmed when it drops the answer', () => {
      expect(judge(asks)).toBe(unproven(c.eval[0]));
    });
    it('is not confirmed when it prints the answer', () => {
      const does = prints.replace('…', () => asks.replace('_ = ', ''));
      expect(judge(does)).toBe(unproven(c.eval[0]));
    });
  }
);

/** Per language: statements that take the answer apart, `†` for what asks. The
 * first ones want a certain one, the others only show it. */
const FORMS: Record<string, { judges: string[]; shows: string[] }> = {
  Go: {
    judges: [
      'switch † {\n  case ask.Refund:\n    right++\n  default:\n    wrong++\n  }',
      // Two answers in one call: how far are they apart?
      'a := †\n  d := compare(a, a)\n  fmt.Println(d)',
      // Or how far is one from something else?
      'n := points(†, want)\n  fmt.Println(n)',
    ],
    shows: [
      'switch a := †; a {\n  case ask.Refund:\n    fmt.Println("refund")\n  default:\n    fmt.Println(a)\n  }',
    ],
  },
  Java: {
    judges: [
      'switch (†) {\n  case REFUND -> right++;\n  default -> wrong++;\n}',
      'boolean ok = switch (†) {\n  case REFUND -> true;\n  default -> false;\n};\ncount(ok)',
    ],
    shows: [
      'switch (†) {\n  case REFUND -> System.out.println("refund");\n  default -> System.out.println("other");\n}',
    ],
  },
  Kotlin: {
    judges: [
      'when (†) {\n  Label.REFUND -> right++\n  else -> wrong++\n}',
      'when (val a = †) {\n  is Label.Refund -> right += 1\n  else -> error("$a")\n}',
    ],
    shows: [
      'when (val a = †) {\n  null -> missing++\n  else -> println(a)\n}',
      'val a = † ?: throw IllegalStateException("no answer")\nprintln(a)',
      'val a = † ?: error("no answer")\nprintln(a)',
    ],
  },
  'C#': {
    judges: [
      'switch (†) {\n  case Label.Refund:\n    right++;\n    break;\n  default:\n    wrong++;\n    break;\n}',
      'right += † switch { Label.Refund => 1, _ => 0 }',
    ],
    shows: [
      'switch (†) {\n  case null:\n    missing++;\n    break;\n}',
      'var a = † ?? throw new Exception("no answer");\nConsole.WriteLine(a)',
    ],
  },
  PHP: {
    judges: [
      'match (†) {\n  Label::Refund => $right++,\n  default => $wrong++,\n}',
      '$all = [†];\n$right = array_filter($all, fn($a) => $a === "Paris");\necho count($right)',
    ],
    shows: [
      "match (†) {\n  Label::Refund => print('refund'),\n  default => print('other'),\n}",
    ],
  },
  Rust: {
    judges: [
      'match † {\n  Label::Refund => println!("ok"),\n  other => { wrong += 1; println!("{other:?}"); }\n}',
      'match † {\n  Ok(Label::Refund) => right += 1,\n  _ => wrong += 1,\n}',
      'if let Label::Refund = † { right += 1; }',
      'let Label::Refund = † else { panic!("wrong") }',
    ],
    shows: [
      'match † {\n  Ok(a) => println!("{a}"),\n  Err(Error::Timeout) => failed += 1,\n  Err(e) => eprintln!("{e}"),\n}',
      'match † {\n  Ok(Answer { text, .. }) => { count += 1; println!("{text}"); }\n  Err(e) => eprintln!("{e}"),\n}',
      'if let Some(a) = † { println!("{a}"); }',
    ],
  },
  Swift: {
    judges: [
      'guard case .refund = † else { fatalError("wrong") }',
      'if case .refund = † { right += 1 }',
      'let ok = †.isRefund\nprint(ok)',
      'switch † {\ncase .refund: right += 1\ndefault: wrong += 1\n}',
    ],
    shows: [
      'switch † {\ncase .success(let a): print(a)\ncase .failure(let e): failed += 1\n}',
      'if case .success(let a) = † { print(a) }',
    ],
  },
  Dart: {
    judges: [
      'switch (†) {\n  case Label.refund:\n    right++;\n  default:\n    wrong++;\n}',
    ],
    shows: ['switch (†) {\n  case null:\n    missing++;\n}'],
  },
  Elixir: {
    judges: [
      'assert {:ok, "Paris" <> _} = †',
      'assert {:ok, ^want} = †',
      '{:ok, :refund} = †',
      '%{label: "refund"} = †',
      'a = †\ngrade a',
      'case † do\n  :refund -> exit(:normal)\n  _ -> exit(1)\nend',
    ],
    shows: [
      '{:ok, a} = †\nIO.puts(a)',
      'assert {:ok, a} = †\nIO.puts(a)',
      'case † do\n  {:ok, a} -> IO.puts(a)\n  {:error, e} -> exit(e)\nend',
    ],
  },
};
describe.each(Object.entries(FORMS))(
  'an eval that takes the answer apart: %s',
  (name, { judges, shows }) => {
    it.each(judges)('is confirmed when it wants a certain one: %s', (does) => {
      expect(verdictOf(name, does)).toBe(`present ${CASES[name].eval[0]}`);
    });
    it.each(shows)('is not confirmed when it takes any: %s', (does) => {
      expect(verdictOf(name, does)).toBe(unproven(CASES[name].eval[0]));
    });
  }
);

/** Per language: an eval with a list of cases, one of them, and what it does with
 * an answer: it judges it or shows it. */
const LISTS: Record<string, [string, string, string, string]> = {
  Go: [
    'package main\nimport "example.com/x/ask"\nfunc main() {\n  for _, c := range []Case{\n…  } {\n    got := ask.Ask(real, c.q)\n    †\n  }\n}\n',
    '    {q: "Capital of N?", want: "City N"},\n',
    'if got != c.want { os.Exit(1) }',
    'fmt.Println(got, c.want)',
  ],
  Java: [
    'package evals;\nimport shop.Ask;\nclass AnswersEval {\n  static final List<Case> CASES = List.of(\n…    new Case("q", "a"));\n  @Test void a() {\n    for (var c : CASES) {\n      var got = Ask.ask(real, c.q());\n      †\n    }\n  }\n}\n',
    '    new Case("Capital of N?", "City N"),\n',
    'assertEquals(c.want(), got);',
    'System.out.println(c.want() + got);',
  ],
  Ruby: [
    'require_relative "../lib/ask"\n[\n…].each do |q, want|\n  got = Asker.new.ask(real, q)\n  †\nend\n',
    '  ["Capital of N?", "City N"],\n',
    'exit 1 unless got == want',
    'puts got, want',
  ],
};
describe.each(Object.entries(LISTS))(
  'an eval with many cases: %s',
  (name, [eval_, one, judges, shows]) => {
    const c = CASES[name];
    const judge = (does: string) => {
      const many = Array.from({ length: 1_000 }, (_, i) =>
        one.replaceAll('N', String(i))
      );
      const files = {
        ...c.project,
        [c.file]: c.code,
        [c.eval[0]]: eval_
          .replace('…', () => many.join(''))
          .replace('†', () => does),
      };
      return verdictsOf({ files, file: c.file })['CL-EVAL'];
    };
    it('is confirmed when it judges the answers', () => {
      expect(judge(judges)).toBe(`present ${c.eval[0]}`);
    });
    it('is not confirmed when it only shows them', () => {
      expect(judge(shows)).toBe(unproven(c.eval[0]));
    });
  }
);

/** Per language, `†` for the answer: a text or a writer that gets the answers,
 * and is then only shown; and one that is judged, or written to a file. */
const COLLECTS: Record<string, { shows: string[]; judges: string[] }> = {
  Go: {
    shows: [
      'w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, 0, 0)\nfmt.Fprintf(w, "%s", †)\nw.Flush()',
      'fmt.Fprintln(os.Stdout, †)',
      'var b strings.Builder\nfmt.Fprintf(&b, "%s", †)\nfmt.Println(b.String())',
      'b := new(bytes.Buffer)\nb.WriteString(†)\nfmt.Println(b.String())',
      'if r.answer, err = †; err != nil {\n  log.Fatal(err)\n}\nfmt.Println(r)',
      'r := result{answer: †}\nfmt.Println(r)\n}\nfunc (r result) String() string {\n  return "A: " + r.answer',
      'if a, err := †; err == nil {\n  fmt.Println(a)\n}',
    ],
    judges: [
      'var b strings.Builder\nfmt.Fprintf(&b, "%s", †)\nif b.String() != "a" {\n  os.Exit(1)\n}',
      'var b strings.Builder\nb.WriteString(†)\nos.WriteFile("a.txt", []byte(b.String()), 0o600)',
      'r := result{answer: †}\nkit.Run(r)\n}\nfunc (r result) Right() bool {\n  return r.answer',
      'w, _ := os.Create("a.txt")\nfmt.Fprintln(w, †)',
      'if r.answer, err = †; err != nil || r.answer != "a" {\n  os.Exit(1)\n}',
      'if r.ok = check(†); !r.ok {\n  os.Exit(1)\n}',
    ],
  },
  Java: {
    shows: [
      'StringBuilder b = new StringBuilder(); b.append(†); System.out.println(b)',
      'PrintStream out = System.out; out.println(†)',
      'answer = †; System.out.println(this); } public String toString() { return "A: " + answer',
    ],
    judges: [
      'StringBuilder b = new StringBuilder(); b.append(†); assertEquals("a", b.toString())',
      'StringBuilder b = new StringBuilder("a"); assertTrue(b.toString().contains(†))',
    ],
  },
  Kotlin: {
    shows: [
      'val b = StringBuilder()\n  b.appendLine(†)\n  println(b)',
      'println(buildString { append(†) })',
    ],
    judges: [
      'val b = StringBuilder()\n  b.appendLine(†)\n  assertEquals("a", b.toString())',
      'val b = StringBuilder("a")\n  check(b.contains(†))',
    ],
  },
  'C#': {
    shows: [
      'var b = new StringBuilder(); b.AppendLine(†); Console.WriteLine(b)',
      'var o = Console.Out; o.WriteLine(†)',
    ],
    judges: [
      'var b = new StringBuilder(); b.AppendLine(†); Assert.Equal("a", b.ToString())',
    ],
  },
  Ruby: {
    shows: [
      'b = +""\nb << †\nputs b',
      'b = StringIO.new\nb.puts(†)\nputs b.string',
    ],
    judges: [
      'b = +""\nb << †\nabort "wrong" unless b == "a"',
      'b = StringIO.new\nb.puts(†)\nabort "wrong" unless b.string == "a"',
    ],
  },
  PHP: {
    shows: [
      "$b = ''; $b .= †; echo $b",
      'fwrite(STDERR, †)',
      'fputs(STDERR, †)',
      '$this->line(†)',
      '$io->text(†)',
      '$output->writeln(†)',
    ],
    judges: [
      "$b = ''; $b .= †; assert($b === 'a')",
      "$f = fopen('a.txt', 'w'); fwrite($f, †)",
    ],
  },
  Rust: {
    shows: ['let mut b = String::new(); b.push_str(&†); println!("{}", b)'],
    judges: ['let mut b = String::new(); b.push_str(&†); assert_eq!(b, "a")'],
  },
  Swift: {
    shows: ['var b = ""\nb += †\nprint(b)'],
    judges: ['var b = ""\nb += †\nprecondition(b == "a")'],
  },
  Dart: {
    shows: ['final b = StringBuffer(); b.writeln(†); print(b)'],
    judges: [
      "final b = StringBuffer(); b.writeln(†); expect(b.toString(), 'a')",
    ],
  },
};
describe.each(Object.entries(COLLECTS))(
  'an eval that collects the answers: %s',
  (name, { shows, judges }) => {
    it.each(shows)('is not confirmed when it shows them: %s', (does) => {
      expect(verdictOf(name, does)).toBe(unproven(CASES[name].eval[0]));
    });
    it.each(judges)('is confirmed when it judges them: %s', (does) => {
      expect(verdictOf(name, does)).toBe(`present ${CASES[name].eval[0]}`);
    });
  }
);

/** The same on one line and on many. */
describe('a block of Ruby', () => {
  const judge = (does: string) => {
    const c = CASES.Ruby;
    const asks = does.replace(/\bask\((.*?\])\)/g, 'Asker.new.ask(real, $1)');
    const files = {
      ...c.project,
      [c.file]: c.code,
      [c.eval[0]]:
        `require_relative "../lib/ask"\nCASES = [{ q: "Capital of France?", want: "Paris" }]\n${asks}\n`,
    };
    return verdictsOf({ files, file: c.file })['CL-EVAL'];
  };
  it.each([
    'CASES.each { |c| c[:got] = ask(c[:q]) }\nCASES.each { |c| puts(c[:got] == c[:want] ? "ok" : "wrong") }',
    'CASES.each do |c|\n  c[:got] = ask(c[:q])\nend\nCASES.each do |c|\n  puts(c[:got] == c[:want] ? "ok" : "wrong")\nend',
    'got = {}\nCASES.each { |c| got[c[:q]] = ask(c[:q]) }\nputs got.count { |q, a| a.include?("Paris") }',
    'rows = CASES.map { |c| { want: c[:want], got: ask(c[:q]) } }\nputs rows.count { |r| r[:got].include?(r[:want]) }',
    'CASES.each { |c| a = ask(c[:q]); puts a; exit 1 unless a =~ /Paris/ }',
    'CASES.each { |c| [c].each { |d| abort "wrong" if ask(d[:q]) != d[:want] } }',
    'CASES.each { |c| ask(c[:q]).then { |a| grade a } }',
    'CASES.each do |c|\n  a = ask(c[:q])\n  grade a\nend',
    'CASES.each { |c| c[:got] = ask(c[:q]) }\nCASES.each { |r| puts(r[:got] == r[:want] ? "ok" : "wrong") }',
    'rows = CASES.each { |c| c[:got] = ask(c[:q]) }\nputs rows.count { |r| r[:got] == r[:want] }',
    'for c in CASES do\n  c[:got] = ask(c[:q])\nend\nCASES.each { |r| puts(r[:got] == r[:want] ? "ok" : "wrong") }',
  ])('is judged in: %s', (does) => {
    expect(judge(does)).toBe(`present ${CASES.Ruby.eval[0]}`);
  });
  it.each([
    'rows = CASES.map { |c| [c[:q], ask(c[:q])] }\nrows.each { |q, a| puts "#{q} #{a}" }',
    'rows = CASES.map { |c| { q: c[:q], a: ask(c[:q]) } }\nrows.each { |r| puts "#{r[:q].ljust(40)} #{r[:a]}" }',
    'rows = CASES.map { |c| { q: c[:q], a: ask(c[:q]) } }\nrows.each do |r|\n  puts r[:q]\n  puts r[:a]\nend',
    'answers = {}\nCASES.each { |c| answers[c[:q]] = ask(c[:q]) }\nanswers.each { |q, a| puts "#{q}: #{a}" }',
    'answers = {}\nCASES.each { |c| answers[c[:q]] = ask(c[:q]) }\nanswers.each do |q, a|\n  puts "#{q}: #{a}"\nend',
    'CASES.each { |c| a = ask(c[:q]); puts c[:q]; puts a }',
    'CASES.each { |c| [c].each { |d| puts ask(d[:q]) } }',
    'CASES.each { |c| c[:got] = ask(c[:q]) }\nCASES.each { |r| puts r[:got] }',
    'CASES.each { |c| c = ask(c[:q]); puts c }\nputs "many" if CASES.size > 3',
    'RUNS.each { |n| CASES.each { |c| c[:got] = ask(c[:q]) } }\nputs "many" if RUNS.size > 3',
    'def run(c)\n  return { q: c[:q], a: ask(c[:q]) }\nend\nrows = CASES.map { |c| run(c) }\nrows.each { |r| puts r[:a] }',
  ])('is only shown in: %s', (does) => {
    expect(judge(does)).toBe(unproven(CASES.Ruby.eval[0]));
  });
});

it('stays fast on a function in many packages with the name of a log', () => {
  const text = `${'slog.'.repeat(32)}keep(ask(1))\n`;
  const units = unitsOf([{ file: 'e.go', text }]);
  const asked = [{ file: 'e.go', at: text.indexOf('ask'), name: 'ask' }];
  expect(timeOf(() => onlyShows({ units, asked }))).toBeLessThan(2_000);
});
/** The largest eval that is read: 200 KB. */
it.each([
  ['e.go', 'xN := xN\n'],
  ['e.go', 'fmt.Println(xN)\n'],
  ['e.go', 'f(x, '],
  ['e.go', 'x == '],
  ['e.rb', 'x << xN\n'],
  ['e.kt', 'x x '],
  ['e.rb', 'x |> x '],
  ['e.rb', 'puts xN\n'],
  ['e.rb', 'x { |x| x } '],
  ['e.rb', 'x { '],
  ['e.go', 'for _, x := range x {\n'],
  ['e.kt', 'x.map { x -> x }\n'],
  ['e.go', 'for _, x := range x {\nx.y = x\n'],
  ['e.go', 'func a(x int) { a(x) }\n'],
  ['e.rb', 'def x(x)\n'],
  ['e.kt', 'x.let { it }\n'],
  ['e.kt', 'when (x) { x -> x }\n'],
  ['e.exs', 'x -> x\n'],
  ['e.go', 'else if x\n'],
])('stays fast on a hostile eval: %s, %j', (file, part) => {
  let n = 0;
  const text = `x := ask(1)\n${part.repeat(199_000 / part.length)}`.replace(
    /(?<=x)N/g,
    () => `${n++ % 3_000 || ''}`
  );
  const units = unitsOf([{ file, text }]);
  const asked = [{ file, at: text.indexOf('ask'), name: 'ask' }];
  expect(timeOf(() => onlyShows({ units, asked }))).toBeLessThan(20_000);
});
it('gives up on answers that go up through hundreds of names', () => {
  const steps = Array.from(
    { length: 4_000 },
    (_, i) => `  x${i} = x${i + 1}\n`
  );
  const text = `for {\n${steps.join('')}  x4000 = ask(1)\n}\n`;
  const units = unitsOf([{ file: 'e.go', text }]);
  const asked = [{ file: 'e.go', at: text.indexOf('ask'), name: 'ask' }];
  const shows = () => expect(onlyShows({ units, asked })).toBe(true);
  expect(timeOf(shows)).toBeLessThan(8_000);
});
it('cannot tell what an eval with a million signs does', () => {
  const judge = (more: string) => {
    const text = `if ask(1) != "a" {\n  wrong++\n}\n${more}`;
    const units = unitsOf([{ file: 'e.go', text }]);
    return onlyShows({ units, asked: [{ file: 'e.go', at: 3, name: 'ask' }] });
  };
  expect(judge('')).toBe(false);
  expect(judge('x := 1\n'.repeat(150_000))).toBe(true);
});
it('stays fast on an answer that goes through thousands of names', () => {
  const steps = Array.from({ length: 8_000 }, (_, i) => `x${i + 1} := x${i}\n`);
  const text = `x0 := ask(1)\n${steps.join('')}fmt.Println(x8000)\n`;
  const units = unitsOf([{ file: 'e.go', text }]);
  const asked = [{ file: 'e.go', at: text.indexOf('ask'), name: 'ask' }];
  const shows = () => expect(onlyShows({ units, asked })).toBe(true);
  expect(timeOf(shows)).toBeLessThan(8_000);
});
