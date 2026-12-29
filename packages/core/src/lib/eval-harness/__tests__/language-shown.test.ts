import { unitsOf } from '../language-links';
import { onlyShows } from '../language-shown';
import { CASES } from './fixtures/language-cases';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

const unproven = (file: string) =>
  `unknown ${file}: it only shows or keeps its answers`;
const onlyLooks = (file: string) =>
  `unknown ${file}: it only looks whether there is an answer`;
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
 * first ones want a certain one, the others only show it, or only look whether
 * there is one. */
const FORMS: Record<
  string,
  { judges: string[]; shows?: string[]; looks?: string[] }
> = {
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
    looks: [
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
    looks: [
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
    looks: ['switch (†) {\n  case null:\n    missing++;\n}'],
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
  (name, { judges, shows = [], looks = [] }) => {
    it.each(judges)('is confirmed when it wants a certain one: %s', (does) => {
      expect(verdictOf(name, does)).toBe(`present ${CASES[name].eval[0]}`);
    });
    it.each([...shows, ...looks])(
      'is not confirmed when it takes any: %s',
      (does) => {
        const why = looks.includes(does) ? onlyLooks : unproven;
        expect(verdictOf(name, does)).toBe(why(CASES[name].eval[0]));
      }
    );
  }
);

/** Per language, `†` for what asks: evals that only want some answer, and near
 * forms that say more about it. */
const LOOKS: Record<string, { looks: string[]; judges: string[] }> = {
  Go: {
    looks: [
      'a := †\n  if a == "" { os.Exit(1) }',
      'a := †\n  if strings.TrimSpace(a) == "" { t.Fatalf("empty: %q", a) }',
      'a := †\n  if len(a) == 0 { os.Exit(1) }\n  fmt.Println(a)',
      'require.NotNil(t, †)',
      'a := †\n  assert.NotEmpty(t, a, "no answer to %s", q)',
      'res := †\n  if res == nil || res.Choices[0].Message.Content == "" { os.Exit(1) }',
      'a := †\n  ok := a != ""\n  if !ok { t.Errorf("no answer: %q", a) }',
      'filled(†)\n}\nfunc filled(a string) {\n  if strings.TrimSpace(a) == "" { panic("no answer") }',
      'a := †\n  switch {\n  case a == "":\n    os.Exit(1)\n  default:\n    fmt.Println(a)\n  }',
      'var all []string\n  for _, q := range qs {\n    a := †\n    all = append(all, a)\n    if a != "" { passed++ }\n  }\n  if passed < len(all) { os.Exit(1) }',
      'a := †\n  if a == " " { os.Exit(1) }',
      'a := †\n  if !regexp.MustCompile(`\\S`).MatchString(a) { os.Exit(1) }',
      'var all, filled []string\n  for _, q := range qs {\n    a := †\n    all = append(all, a)\n    if a != "" { filled = append(filled, a) }\n  }\n  if len(filled) < len(all) { os.Exit(1) }',
    ],
    judges: [
      'a := †\n  if a == "" || !strings.Contains(a, "Paris") { os.Exit(1) }',
      'a := †\n  if len(a) == 0 || len(a) > 280 { os.Exit(1) }',
      'a := †\n  if a == "" { os.Exit(1) }\n  if a != want { os.Exit(1) }',
      'a := †\n  if !a.IsRefund { os.Exit(1) }',
      'a := †\n  if a.Status == "" { os.Exit(1) }',
      'a := †\n  require.NotEmpty(t, re.FindString(a))',
      'issues := lint(†)\n  if len(issues) > 0 { os.Exit(1) }',
      'if !good(†) { os.Exit(1) }\n}\nfunc good(a string) bool {\n  return strings.TrimSpace(a) == "Paris"',
      'a := †\n  switch {\n  case a == "":\n    empty++\n  case a != want:\n    wrong++\n  }',
      'a := †\n  require.NotEmpty(t, a)\n  assert.JSONEq(t, want, a)',
      'a := †\n  m := re.FindStringSubmatch(a)\n  if m == nil { t.Fatal("no city") }',
      'a := †\n  if a != "B" { os.Exit(1) }',
      'a := †\n  if strings.Contains(a, " ") { os.Exit(1) }',
      'a := †\n  if !regexp.MustCompile(`^\\S+$`).MatchString(a) { os.Exit(1) }',
      'var all, right []string\n  for _, q := range qs {\n    a := †\n    all = append(all, a)\n    if strings.Contains(a, "Paris") { right = append(right, a) }\n  }\n  if len(right) < len(all) { os.Exit(1) }',
    ],
  },
  Java: {
    looks: [
      'assertNotNull(†)',
      'var a = †; if (a == null || a.isBlank()) { throw new AssertionError("blank: " + a); }',
      'var a = †; assertTrue(a.length() > 0)',
      'var a = †; assertThat(a).isNotNull().isNotBlank()',
      'var a = †; assertThat(a, not(emptyString()))',
      'var a = †; assertAll(() -> assertNotNull(a), () -> assertFalse(a.isBlank()))',
      'var a = Optional.ofNullable(†).orElseThrow(); System.out.println(a)',
      'var all = new ArrayList<String>(); all.add(†); assertTrue(all.stream().noneMatch(String::isBlank))',
      'var all = new ArrayList<String>(); all.add(†); assertEquals(all.size(), all.stream().filter(x -> !x.isBlank()).count())',
      'var a = †; assertTrue(a.matches("(?s).+"))',
      'var a = †; assertTrue(Pattern.compile("\\\\S").matcher(a).find())',
      'var all = new ArrayList<String>(); all.add(†); var filled = all.stream().filter(x -> !x.isBlank()).toList(); assertEquals(all.size(), filled.size())',
    ],
    judges: [
      'var a = †; assertThat(a).isNotBlank().contains("Paris")',
      'var a = †; assertTrue(!a.isEmpty() && a.length() < 280)',
      'var a = †; assertThat(a.length()).isGreaterThan(20)',
      'assertTrue(†.isRefund())',
      'assertEquals(Label.NONE, †)',
      'var errors = validator.validate(†); assertTrue(errors.isEmpty())',
      'var all = new ArrayList<String>(); all.add(†); assertTrue(all.stream().allMatch(x -> x.contains("Paris")))',
      'int points = switch (†) { case "Paris" -> 1; default -> 0; }; total += points',
      'var a = †; assertTrue(a.matches("\\\\S+"))',
      'var r = †; var text = switch (r) { case Ok ok -> ok.text(); default -> ""; }; assertEquals("Paris", text)',
    ],
  },
  Kotlin: {
    looks: [
      'val a = †\n  check(a.isNotEmpty()) { "empty: $a" }',
      'val a = requireNotNull(†) { "no answer" }\n  println(a)',
      'val a = †\n  if (a.isNullOrBlank()) exitProcess(1)',
      'val a = †\n  a.shouldNotBeNull().shouldNotBeBlank()',
      'val a = †\n  a shouldNotBe ""',
      'val all = qs.map { † }\n  assertTrue(all.all { it.isNotBlank() })',
      'val all = qs.map { † }\n  assertTrue(all.none { a -> a.isBlank() })',
      'val a = †\n  when {\n    a.isBlank() -> error("no answer")\n    else -> println(a)\n  }',
      'val a = runBlocking { † }\n  assertNotNull(a)',
      'val a = †\n  a shouldMatch ".+".toRegex()',
      'val all = qs.map { q -> async { † } }.awaitAll()\n  assertTrue(all.none { it.isBlank() })',
      'val all = qs.map { † }\n  check(all.filterNotNull().size == all.size)',
    ],
    judges: [
      'val a = † ?: error("no answer")\n  assertEquals("Paris", a)',
      'val a = †\n  assertTrue(a.isNotBlank() && "Paris" in a)',
      'val a = †\n  a.shouldNotBeNull().shouldContain("Paris")',
      'val a = †\n  require(a.length <= 280)',
      'assertTrue(†.approved)',
      'val all = qs.map { † }\n  assertTrue(all.all { it.contains("Paris") })',
      'val issues = lint(†)\n  check(issues.isEmpty())',
      'val a = †\n  when {\n    a.isBlank() -> error("no answer")\n    "Paris" in a -> right++\n    else -> wrong++\n  }',
      'val a = runCatching { † }.getOrNull()\n  assertEquals("Paris", a)',
      'val all = qs.map { † }\n  assertNotNull(all.firstOrNull { "Paris" in it })',
      'val all = qs.map { q -> async { † } }.awaitAll()\n  assertTrue(all.none { "sorry" in it })',
    ],
  },
  'C#': {
    looks: [
      'Assert.NotNull(†)',
      'var a = †; Assert.False(string.IsNullOrWhiteSpace(a), $"got {a}")',
      'var a = †; Assert.That(a, Is.Not.Null.And.Not.Empty)',
      'var a = †.GetAwaiter().GetResult(); Assert.NotNull(a)',
      'var a = †; a.Should().NotBeNull().And.NotBeEmpty()',
      'var a = †; if (a is null or "") throw new Exception("none")',
      'var a = †; Assert.IsType<string>(a)',
      'var all = qs.Select(q => †).ToList(); Assert.All(all, a => Assert.NotEmpty(a))',
      'var all = new Dictionary<string, string>(); foreach (var c in cases) all[c.Want] = †; Assert.All(all, a => Assert.NotEmpty(a.Value))',
      'var all = await Task.WhenAll(qs.Select(q => †)); Assert.All(all, a => Assert.NotEmpty(a))',
      'var a = †; Assert.Matches(@"\\S", a)',
      'var all = qs.Select(q => †).ToList(); var filled = all.Where(a => a != "").ToList(); if (filled.Count < all.Count) throw new Exception("empty")',
      'var r = †; var text = r switch { Ok ok => ok.Text, _ => "" }; Assert.NotEmpty(text)',
    ],
    judges: [
      'var a = †; Assert.That(a, Is.Not.Null.And.Contains("Paris"))',
      'var a = †; a.Should().NotBeNull().And.Contain("Paris")',
      'var a = †; if (a is not Label.Refund) throw new Exception("wrong")',
      'var a = †; Assert.True(a.Length <= 280)',
      'var a = †; Assert.IsType<Refund>(a)',
      'Assert.True(†.IsRefund)',
      'var all = qs.Select(q => †).ToList(); Assert.All(all, a => Assert.Contains("Paris", a))',
      'var all = new Dictionary<string, string>(); foreach (var c in cases) all[c.Want] = †; foreach (var (want, a) in all) Assert.Equal(want, a)',
      'var r = †; var text = r switch { Ok ok => ok.Text, _ => "" }; Assert.Equal("Paris", text)',
      'var r = †; var points = r switch { null => 0, Label.Refund => 1, _ => 0 }; if (points == 0) throw new Exception("wrong")',
    ],
  },
  Ruby: {
    looks: [
      'exit 1 if †.empty?',
      'a = †\nabort "no answer: #{a}" unless a.present?',
      'a = †\nraise "no answer" unless a',
      'refute_nil †',
      'a = †\nexpect(a).not_to be_empty',
      'a = †\nexpect(a.length).to be > 0',
      'a = †\nexpect(a).to be_a(String).and be_present',
      'all = QS.map { |q| † }\nexit 1 if all.any?(&:empty?)',
      'all = QS.map { |q| † }\nabort "no" unless all.all? { |a| a.present? }',
      'a = †\nexit 1 unless a =~ /\\S/',
      'a = †\nexpect(a).to match(/.+/)',
      'all = QS.map { |q| † }\nfilled = all.reject(&:empty?)\nexit 1 if filled.size < all.size',
      'a = Async { † }.wait\nexit 1 if a.empty?',
      'r = †\ntext = case r\n       when Ok then r.text\n       else ""\n       end\nexit 1 if text.empty?',
      'a = begin\n  †\nrescue StandardError\n  nil\nend\nexit 1 if a.nil?',
    ],
    judges: [
      'a = †\nexit 1 if a.empty? || a != "Paris"',
      'a = †\nexpect(a).not_to be_empty\nexpect(a).to match(/Paris/)',
      'exit 1 unless †.approved?',
      'a = †\nexpect(a.length).to be <= 280',
      'a = †\nexit 1 if a[/Paris/].nil?',
      'a = †\nexpect(a).to be true',
      'all = QS.map { |q| † }\nexit 1 unless all.all?(&:refund?)',
      'a = †\nmissing = WANTED - a.split(",")\nexit 1 unless missing.empty?',
      'a = †\nexpect(a).not_to match(/\\s/)',
      'short = †\nlong = †\nexit 1 unless short.size < long.size',
      'a = Async { † }.wait\nexit 1 unless a == "Paris"',
      'r = †\ntext = case r\n       when Ok then r.text\n       else ""\n       end\nexit 1 unless text == "Paris"',
      'a = begin\n  †\nrescue StandardError\n  nil\nend\nexit 1 unless a == "Paris"',
    ],
  },
  PHP: {
    looks: [
      "$a = †; if (trim($a) === '') { exit(1); }",
      '$a = †; if (empty($a)) { exit(1); }',
      "$a = †; assert(is_string($a) && $a !== '')",
      '$a = †; if (!$a) { exit(1); }',
      '$this->assertNotEmpty(†)',
      '$a = †; expect($a)->toBeString()->not->toBeEmpty()',
      "$all = array_map(fn($q) => †, $qs); foreach ($all as $a) { if ($a === '') exit(1); }",
      "$all = []; foreach ($cases as $c) { $all[] = [$c['want'], †]; } foreach ($all as [$want, $got]) { if ($got === '') exit(1); }",
      "$a = †; if (!preg_match('/\\S/', $a)) { exit(1); }",
      '$all = array_map(fn($q) => †, $qs); if (count(array_filter($all)) < count($all)) exit(1)',
      "$r = †; $text = match (true) { $r instanceof Ok => $r->text, default => '' }; if ($text === '') exit(1)",
    ],
    judges: [
      "$a = †; if ($a === '' || !str_contains($a, 'Paris')) { exit(1); }",
      "$a = †; expect($a)->not->toBeEmpty()->toContain('Paris')",
      '$a = †; if (strlen($a) > 280) { exit(1); }',
      '$a = †; if (!$a->isRefund) { exit(1); }',
      "$data = json_decode(†, true); if ($data['city'] === '') { exit(1); }",
      '$errors = validate(†); $this->assertEmpty($errors)',
      '$a = †; if (json_decode($a) === null) { exit(1); }',
      "$all = []; foreach ($cases as $c) { $all[] = [$c['want'], †]; } foreach ($all as [$want, $got]) { if ($got !== $want) exit(1); }",
      "$a = †; $this->assertNotEmpty($a); $points = match (true) { str_contains($a, 'Paris') => 1, default => 0 }",
      "$all = array_map(fn($q) => †, $qs); $right = array_filter($all, 'isRight'); if (count($right) < count($all)) exit(1)",
      "$r = †; $text = match (true) { $r instanceof Ok => $r->text, default => '' }; if ($text !== 'Paris') exit(1)",
    ],
  },
  Rust: {
    looks: [
      'let a = †.unwrap(); println!("{a}")',
      'let a = †; assert!(!a.trim().is_empty(), "got {}", a)',
      'assert!(†.is_some())',
      'let a = †; assert_ne!(a, "")',
      'let a = †; if a.len() == 0 { panic!("empty: {a}"); }',
      'let Some(a) = † else { panic!("no answer") }; println!("{a}")',
      'let all: Vec<String> = qs.iter().map(|q| †).collect(); for a in &all { assert!(!a.is_empty()); }',
      'let a = †; assert!(Regex::new(r"\\S").unwrap().is_match(&a))',
      'let all: Vec<String> = qs.iter().map(|q| †).collect(); let filled: Vec<_> = all.iter().filter(|a| !a.is_empty()).collect(); if filled.len() < all.len() { std::process::exit(1); }',
    ],
    judges: [
      'let a = †.unwrap(); assert_eq!(a, "Paris")',
      'let a = †; assert!(!a.is_empty() && a.contains("Paris"))',
      'let a = †; assert!(a.len() <= 280)',
      'let a = †; assert!(a.is_refund())',
      'assert!(matches!(†, Some(Label::Refund)))',
      'let a = †; assert!(a.find("Paris").is_some())',
      'let n = score(†); assert_ne!(n, 0)',
      'let a = †; assert!(Regex::new(r"^\\d+$").unwrap().is_match(&a))',
    ],
  },
  Swift: {
    looks: [
      'let a = †\nprecondition(!a.isEmpty)',
      'let a = †\nXCTAssertNotNil(a, "no answer")',
      'let a = try XCTUnwrap(†)\nprint(a)',
      'let a = †\n#expect(!a.isEmpty, "got \\(a)")',
      'guard let a = †, !a.isEmpty else { fatalError("no answer") }',
      'let a = †\nXCTAssertGreaterThan(a.count, 0)',
      'var all: [String] = []\nfor q in qs { all.append(†) }\nXCTAssertTrue(all.allSatisfy { !$0.isEmpty })',
      'let a = String(describing: †)\nXCTAssertFalse(a.isEmpty)',
      'let a = †\nprecondition(a.range(of: "\\\\S", options: .regularExpression) != nil)',
    ],
    judges: [
      'let a = †\nXCTAssertNotNil(a)\nXCTAssertEqual(a, "Paris")',
      'let a = †\nXCTAssertTrue(!a.isEmpty && a.contains("Paris"))',
      'let a = †\n#expect(a.contains("Paris"))',
      'let a = †\nXCTAssertNotNil(a.range(of: "Paris"))',
      'let a = †\nXCTAssertLessThan(a.count, 280)',
      'guard let a = †, a == "Paris" else { fatalError("no answer") }',
      'let a = String(describing: †)\nXCTAssertEqual(a, "Paris")',
    ],
  },
  Dart: {
    looks: [
      "final a = †; expect(a, isNotNull, reason: 'got $a')",
      'final a = †; expect(a, allOf(isNotNull, isNotEmpty))',
      'final a = †; expect(a, isA<String>())',
      'final a = †; expect(a.length, greaterThan(0))',
      "final a = †; if (a == null || a.trim() == '') throw Exception('empty: $a')",
      'final all = [for (final q in qs) †]; expect(all, everyElement(isNotEmpty))',
      'final all = [for (final q in qs) †]; all.forEach((a) { expect(a, isNotEmpty); })',
      'await expectLater(†, completion(isNotNull))',
      "final a = †; expect(a, matches(r'\\S'))",
      "final r = †; final text = switch (r) { Ok(:final text) => text, _ => '' }; expect(text, isNotEmpty)",
    ],
    judges: [
      "final a = †; expect(a, allOf(isNotEmpty, contains('Paris')))",
      'final a = †; expect(a, isA<Refund>())',
      'final a = †; expect(a.length, lessThan(280))',
      'final a = †; expect(a.isRefund, isTrue)',
      "final a = †; expect(RegExp('Paris').firstMatch(a), isNotNull)",
      "final all = [for (final q in qs) †]; expect(all.every((a) => a.contains('Paris')), isTrue)",
      "final all = [for (final q in qs) †]; all.forEach((a) { expect(a, isNotEmpty); expect(a, contains('Paris')); })",
      "await expectLater(†, completion(contains('Paris')))",
      "final r = †; final text = switch (r) { Ok(:final text) => text, _ => '' }; expect(text, 'Paris')",
    ],
  },
  Elixir: {
    looks: [
      'a = †\nassert is_binary(a)',
      'a = †\nrefute is_nil(a)',
      'a = †\nassert a != "", "got: #{a}"',
      'a = †\nif is_nil(a) or String.trim(a) == "", do: raise("no answer")',
      'a = †\nassert a |> String.trim() |> String.length() > 0',
      'case † do\n  nil -> System.halt(1)\n  a -> IO.puts(a)\nend',
      'all = Enum.map(qs, fn q -> † end)\nassert Enum.all?(all, &(&1 != ""))',
      'all = for c <- cases, do: {c.want, †}\nfor {want, got} <- all, do: assert got != "", want',
      'a = †\nassert a =~ ~r/\\S/',
      'all = Task.async_stream(qs, fn q -> † end) |> Enum.map(fn {:ok, a} -> a end)\nassert Enum.all?(all, &(&1 != ""))',
      'all = Enum.map(qs, fn q -> † end)\nfilled = Enum.reject(all, &(&1 == ""))\nif length(filled) < length(all), do: System.halt(1)',
    ],
    judges: [
      'a = †\nassert is_binary(a) and a =~ "Paris"',
      'a = †\nassert a in ["Paris", "paris"]',
      'a = †\nassert String.length(a) <= 280',
      'assert †.approved',
      'a = †\ndata = Jason.decode!(a)\nassert data["city"] != ""',
      'all = Enum.map(qs, fn q -> † end)\nassert Enum.all?(all, &(&1 =~ "Paris"))',
      'all = for c <- cases, do: {c.want, †}\nfor {want, got} <- all, do: assert got == want',
      'a = †\nassert is_binary(a)\nassert %{"city" => "Paris"} = Jason.decode!(a)',
      'all = Task.async_stream(qs, fn q -> † end) |> Enum.map(fn {:ok, a} -> a end)\nassert Enum.all?(all, &(&1 =~ "Paris"))',
    ],
  },
};
describe.each(Object.entries(LOOKS))(
  'an eval that wants an answer: %s',
  (name, { looks, judges }) => {
    it.each(looks)('is not confirmed when any will do: %s', (does) => {
      expect(verdictOf(name, does)).toBe(onlyLooks(CASES[name].eval[0]));
    });
    it.each(judges)('is confirmed when it says more of it: %s', (does) => {
      expect(verdictOf(name, does)).toBe(`present ${CASES[name].eval[0]}`);
    });
  }
);

/** A language, an eval with `†` for what asks and `◊` for what is wanted of an
 * answer: one that any answer has, and one that only the right one has. */
const GATHERS: [string, string, string, string][] = [
  [
    'Go',
    'answers := []string{†}\n  filled := 0\n  for _, a := range answers {\n    if ◊ { filled++ }\n  }\n  rate := float64(filled) / float64(len(answers))\n  if rate < 0.9 { os.Exit(1) }',
    'a != ""',
    'a == "Paris"',
  ],
  [
    'Go',
    'answers := []string{†}\n  left := slices.DeleteFunc(slices.Clone(answers), func(a string) bool { return ◊ })\n  if len(left) == 0 { os.Exit(1) }',
    'a == ""',
    'a != "Paris"',
  ],
  [
    'Go',
    're := regexp.MustCompile(`◊`)\n  a := †\n  if !re.MatchString(a) { os.Exit(1) }',
    '\\S',
    '^\\d+$',
  ],
  [
    'Java',
    'var all = List.of(†); long good = all.stream().filter(a -> ◊).count(); assertTrue((double) good / total > 0.9)',
    '!a.isBlank()',
    'a.equals("Paris")',
  ],
  [
    'Java',
    'var a = †; assertTrue(Pattern.compile("\\\\S+").matcher(a).◊())',
    'find',
    'matches',
  ],
  [
    'Kotlin',
    'val all = qs.map { † }\n  val rate = all.filter { ◊ }.size.toDouble() / all.size\n  check(rate > 0.9)',
    'it.isNotBlank()',
    'it == "Paris"',
  ],
  [
    'Kotlin',
    'val all = flow { qs.forEach { emit(†) } }.toList()\n  assertTrue(all.all { ◊ })',
    'it.isNotBlank()',
    'it.contains("Paris")',
  ],
  [
    'Kotlin',
    'val all = sequence { for (q in qs) yield(†) }\n  check(all.all { ◊ })',
    'it.isNotBlank()',
    'it.contains("Paris")',
  ],
  [
    'Kotlin',
    'val a = †\n  check(Regex("\\\\S+").◊(a))',
    'containsMatchIn',
    'matches',
  ],
  [
    'C#',
    'var all = new[] { † }; var good = all.Where(a => ◊).ToList(); var rate = 100.0 * good.Count / all.Length; Assert.True(rate > 90)',
    'a != ""',
    'a == "Paris"',
  ],
  [
    'C#',
    'IEnumerable<string> Answers() { foreach (var q in Qs) yield return †; } foreach (var a in Answers()) Assert.◊',
    'NotNull(a)',
    'Equal("Paris", a)',
  ],
  [
    'Ruby',
    'all = QS.map { |q| † }\nrate = all.select { |a| ◊ }.size / all.size.to_f\nexit 1 if rate < 0.9',
    '!a.empty?',
    'a == "Paris"',
  ],
  [
    'Ruby',
    'all = QS.map { |q| † }\ngood = []\nall.each { |a| good << a if ◊ }\nexit 1 if good.size.fdiv(all.size) < 0.9',
    'a != ""',
    'a == "Paris"',
  ],
  [
    'Ruby',
    'def each_answer\n  QS.each { |q| yield † }\nend\neach_answer { |a| exit 1 unless ◊ }',
    'a != ""',
    'a == "Paris"',
  ],
  ['Ruby', 'FORM = /◊/\na = †\nexit 1 unless a =~ FORM', '\\S', 'Paris'],
  [
    'PHP',
    '$all = [†]; $good = array_filter($all, fn($a) => ◊); if (count($good) / count($all) < 0.9) { exit(1); }',
    "$a !== ''",
    "$a === 'Paris'",
  ],
  [
    'PHP',
    'function answers($qs) { foreach ($qs as $q) { yield †; } }\nforeach (answers($qs) as $a) { if (!(◊)) { exit(1); } }',
    "$a !== ''",
    "$a === 'Paris'",
  ],
  [
    'Rust',
    'let all = vec![†]; let rate = all.iter().filter(|a| ◊).count() as f64 / all.len() as f64; assert!(rate > 0.9)',
    '!a.is_empty()',
    'a.as_str() == "Paris"',
  ],
  [
    'Rust',
    'let all: Vec<_> = stream::iter(qs).map(|q| †).buffer_unordered(4).collect().await; assert!(all.iter().all(|a| ◊))',
    '!a.is_empty()',
    'a.contains("Paris")',
  ],
  [
    'Swift',
    'let all = [†]\nlet good = all.filter { ◊ }\nlet rate = Double(good.count) / Double(all.count)\nprecondition(rate > 0.9)',
    '!$0.isEmpty',
    '$0 == "Paris"',
  ],
  [
    'Swift',
    'let all = try await withThrowingTaskGroup(of: String.self) { group in\n  for q in qs { group.addTask { † } }\n  var all: [String] = []\n  for try await a in group { all.append(a) }\n  return all\n}\nprecondition(all.allSatisfy { ◊ })',
    '!$0.isEmpty',
    '$0.contains("Paris")',
  ],
  [
    'Dart',
    'final all = [await †]; final good = all.where((a) => ◊).toList(); expect(good.length / all.length, greaterThan(0.9))',
    'a.isNotEmpty',
    "a == 'Paris'",
  ],
  [
    'Dart',
    'Stream<String> answers() async* { yield await †; } await for (final a in answers()) { expect(a, ◊); }',
    'isNotEmpty',
    "'Paris'",
  ],
  [
    'Elixir',
    'all = Enum.map(qs, fn q -> † end)\ngood = Enum.filter(all, &(◊))\nrate = length(good) / length(all)\nif rate < 0.9, do: System.halt(1)',
    '&1 != ""',
    '&1 =~ "Paris"',
  ],
  [
    'Elixir',
    'tasks = Enum.map(qs, fn q -> Task.async(fn -> † end) end)\nall = Enum.map(tasks, &Task.await/1)\nassert Enum.all?(all, &(◊))',
    '&1 != ""',
    '&1 =~ "Paris"',
  ],
  // An answer that is kept in its case, and a filter that looks at it later.
  [
    'Dart',
    'await Future.wait(cases.map((c) async => c.got = await †));\nfinal wrong = cases.where((c) => ◊).toList();\nexit(wrong.isEmpty ? 0 : 1);',
    'c.got!.isEmpty',
    '!c.got!.contains(c.want)',
  ],
  [
    'Dart',
    'await Future.wait(cases.map((c) async { c.got = await †; }));\nfinal wrong = cases.where((c) => ◊);\nif (wrong.isNotEmpty) exit(1);',
    'c.got!.isEmpty',
    '!c.got!.contains(c.want)',
  ],
  [
    'Dart',
    'await Future.forEach(cases, (c) async => c.got = await †);\nfinal wrong = [for (final c in cases) if (◊) c];\nexit(wrong.isEmpty ? 0 : 1);',
    'c.got!.isEmpty',
    '!c.got!.contains(c.want)',
  ],
  [
    'Dart',
    'final got = <String, String>{};\nfor (final c in cases) { got[c.want] = await †; }\nfinal wrong = got.entries.where((e) => ◊).toList();\nexit(wrong.isEmpty ? 0 : 1);',
    'e.value.isEmpty',
    '!e.value.contains(e.key)',
  ],
  [
    'Dart',
    'final wrong = [for (final c in cases) if (◊) c];\nexit(wrong.isEmpty ? 0 : 1);',
    '(await †).isEmpty',
    '!(await †).contains(c.want)',
  ],
  [
    'Dart',
    'var wrong = 0;\nawait Future.wait(cases.map((c) async { final a = await †; if (◊) wrong++; }));\nexitCode = wrong;',
    'a.isEmpty',
    'a != c.want',
  ],
  [
    'Dart',
    'final got = await Future.wait(cases.map((c) => †));\nfinal wrong = [for (var i = 0; i < got.length; i++) if (◊) got[i]];\nexit(wrong.isEmpty ? 0 : 1);',
    'got[i].isEmpty',
    'got[i] != cases[i].want',
  ],
  [
    'Dart',
    'final got = {for (final c in cases) c.want: await †};\nexit(got.entries.every((e) => ◊) ? 0 : 1);',
    'e.value.isNotEmpty',
    'e.value.contains(e.key)',
  ],
  [
    'Dart',
    'final got = [for (final c in cases) (c.want, await †)];\nfinal wrong = got.where((r) => ◊);\nexit(wrong.isEmpty ? 0 : 1);',
    'r.$2.isEmpty',
    '!r.$2.contains(r.$1)',
  ],
  [
    'Elixir',
    'wrong =\n  for {question, want} <- cases,\n      answer = †,\n      ◊,\n      do: {question, answer}\n\nEnum.each(wrong, fn {q, a} -> IO.puts(:stderr, "#{q}: #{a}") end)\nif wrong != [], do: System.halt(1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'wrong = for {question, want} <- cases, want != nil, answer = †, ◊, do: question\nif Enum.any?(wrong), do: System.halt(1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'wrong = for {question, want} <- cases, answer = †, String.length(question) > 3, ◊, do: question\nunless Enum.empty?(wrong), do: System.halt(1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'wrong =\n  for {question, want} <- cases, answer = †, ◊ do\n    {question, answer}\n  end\nSystem.halt(if wrong == [], do: 0, else: 1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'for {question, want} <- cases, answer = †, ◊, do: raise("wrong: #{question}")',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'for {question, want} <- cases, answer = †, ◊ do\n  IO.puts(answer)\n  System.halt(1)\nend',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'wrong = length(for {question, want} <- cases, answer = †, ◊, do: question)\nif wrong > 0, do: System.halt(1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'for {question, want} <- cases, {:ok, answer} <- [†], ◊, do: raise(question)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'cases\n|> Enum.map(fn {q, want} -> {want, †} end)\n|> Enum.filter(fn {want, answer} -> ◊ end)\n|> case do\n  [] -> :ok\n  _ -> System.halt(1)\nend',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'done = Enum.map(cases, fn {q, want} -> {want, †} end)\nwrong = for {want, answer} <- done, ◊, do: want\nif wrong != [], do: System.halt(1)',
    'answer == ""',
    'not String.contains?(answer, want)',
  ],
  [
    'Elixir',
    'done = Enum.map(cases, fn c -> Map.put(c, :got, †) end)\nwrong = Enum.reject(done, fn c -> ◊ end)\nif wrong != [], do: System.halt(1)',
    'c.got != ""',
    'c.got =~ c.want',
  ],
  [
    'Elixir',
    'done = Enum.map(cases, fn c -> %{c | got: †} end)\nwrong = Enum.count(done, fn c -> not (◊) end)\nSystem.halt(if wrong == 0, do: 0, else: 1)',
    'c.got != ""',
    'c.got =~ c.want',
  ],
  [
    'Elixir',
    'done = for c <- cases, do: Map.put(c, :got, †)\nassert Enum.all?(done, fn c -> ◊ end)',
    'c.got != ""',
    'c.got =~ c.want',
  ],
  [
    'Elixir',
    'with a = †,\n     ◊ do\n  IO.puts(a)\nelse\n  _ -> System.halt(1)\nend',
    'true <- a != ""',
    'true <- String.contains?(a, want)',
  ],
  [
    'Elixir',
    'with {:ok, a} <- †, ◊ do\n  :ok\nelse\n  _ -> System.halt(1)\nend',
    'true <- a != ""',
    'true <- String.contains?(a, want)',
  ],
  [
    'Elixir',
    'with a when ◊ <- † do\n  IO.puts(a)\nelse\n  _ -> exit(1)\nend',
    'a not in [nil, ""]',
    'a == "Paris"',
  ],
  [
    'Elixir',
    'wrong = cases |> Enum.reject(fn {q, want} ->\n  a = †\n  ◊\nend)\nif wrong != [], do: System.halt(1)',
    'a != ""',
    'String.contains?(a, want)',
  ],
  [
    'Elixir',
    'wrong = Enum.flat_map(cases, fn {q, want} ->\n  a = †\n  if ◊, do: [], else: [q]\nend)\nassert wrong == []',
    'a != ""',
    'a =~ want',
  ],
  [
    'C#',
    'await Task.WhenAll(cases.Select(async c => c.Got = await †));\nvar wrong = cases.Where(c => ◊).ToList();\nEnvironment.Exit(wrong.Count == 0 ? 0 : 1);',
    'c.Got == null',
    'c.Got != c.Want',
  ],
  [
    'C#',
    'cases.ForEach(c => c.Got = †);\nvar wrong = cases.Count(c => ◊);\nif (wrong > 0) Environment.Exit(1);',
    'c.Got == null',
    'c.Got != c.Want',
  ],
  [
    'C#',
    'var done = cases.Select(c => c with { Got = † }).ToList();\nvar wrong = done.Where(c => ◊).ToList();\nif (wrong.Any()) Environment.Exit(1);',
    'c.Got == null',
    'c.Got != c.Want',
  ],
  [
    'C#',
    'await Parallel.ForEachAsync(cases, async (c, _) => c.Got = await †);\nEnvironment.Exit(cases.Any(c => ◊) ? 1 : 0);',
    'c.Got == null',
    'c.Got != c.Want',
  ],
  [
    'C#',
    'var wrong = (from c in cases let got = † where ◊ select c).ToList();\nEnvironment.Exit(wrong.Count);',
    'got == ""',
    'got != c.Want',
  ],
  [
    'C#',
    'var got = cases.ToDictionary(c => c.Want, c => †);\nvar wrong = got.Where(p => ◊).ToList();\nEnvironment.Exit(wrong.Count);',
    'p.Value == ""',
    'p.Value != p.Key',
  ],
  [
    'C#',
    'var got = cases.Select(c => new { c.Want, Got = † }).ToList();\nAssert.DoesNotContain(got, r => ◊);',
    'r.Got == null',
    'r.Got != r.Want',
  ],
  [
    'Java',
    'cases.forEach(c -> c.got = †);\nvar wrong = cases.stream().filter(c -> ◊).toList();\nSystem.exit(wrong.isEmpty() ? 0 : 1);',
    'c.got.isBlank()',
    '!c.got.contains(c.want)',
  ],
  [
    'Java',
    'cases.parallelStream().forEach(c -> { c.got = †; });\nlong wrong = cases.stream().filter(c -> ◊).count();\nassertEquals(0, wrong);',
    'c.got.isBlank()',
    '!c.got.contains(c.want)',
  ],
  [
    'Java',
    'Map<String, String> got = new HashMap<>();\nfor (var c : cases) got.put(c.want, †);\nvar wrong = got.entrySet().stream().filter(e -> ◊).toList();\nSystem.exit(wrong.isEmpty() ? 0 : 1);',
    'e.getValue().isBlank()',
    '!e.getValue().contains(e.getKey())',
  ],
  [
    'Java',
    'var got = cases.stream().map(c -> new Result(c, †)).toList();\nvar wrong = got.stream().filter(r -> ◊).count();\nSystem.exit((int) wrong);',
    'r.got().isBlank()',
    '!r.got().contains(r.want())',
  ],
  [
    'Java',
    'cases.stream().peek(c -> c.got = †).forEach(c -> { if (◊) wrong.add(c); });\nSystem.exit(wrong.size());',
    'c.got.isEmpty()',
    '!c.got.equals(c.want)',
  ],
  [
    'Java',
    'cases.forEach(c -> c.setGot(†));\nvar wrong = cases.stream().filter(c -> ◊).toList();\nSystem.exit(wrong.isEmpty() ? 0 : 1);',
    'c.getGot().isBlank()',
    '!c.getGot().contains(c.getWant())',
  ],
  [
    'Kotlin',
    'cases.forEach { c -> c.got = † }\nval wrong = cases.filter { c -> ◊ }\nexitProcess(if (wrong.isEmpty()) 0 else 1)',
    'c.got.isNullOrBlank()',
    'c.got != c.want',
  ],
  [
    'Kotlin',
    'val done = cases.map { c -> c.copy(got = †) }\nval wrong = done.filter { c -> ◊ }\ncheck(wrong.isEmpty())',
    'c.got.isNullOrBlank()',
    'c.got != c.want',
  ],
  [
    'Kotlin',
    'cases.map { c -> async { c.got = † } }.awaitAll()\nval wrong = cases.filter { c -> ◊ }\nif (wrong.isNotEmpty()) exitProcess(1)',
    'c.got.isNullOrBlank()',
    'c.got != c.want',
  ],
  [
    'Kotlin',
    'cases.forEach { it.got = † }\nval wrong = cases.filter { ◊ }\nassertEquals(0, wrong.size)',
    'it.got.isBlank()',
    'it.got != it.want',
  ],
  [
    'Kotlin',
    'val got = cases.associateWith { c -> † }\nval wrong = got.filter { ◊ }\nexitProcess(wrong.size)',
    'it.value.isBlank()',
    'it.value != it.key.want',
  ],
  [
    'Kotlin',
    'val wrong = cases.mapNotNull { c -> val a = †; c.q.takeIf { ◊ } }\ncheck(wrong.isEmpty())',
    'a.isBlank()',
    'a != c.want',
  ],
  [
    'Ruby',
    'cases.each { |c| c[:got] = † }\nwrong = cases.select { |c| ◊ }\nexit(wrong.empty? ? 0 : 1)',
    'c[:got].empty?',
    'c[:got] != c[:want]',
  ],
  [
    'Ruby',
    'done = cases.map { |c| c.merge(got: †) }\nwrong = done.select { |c| ◊ }\nabort "wrong" if wrong.any?',
    'c[:got].empty?',
    'c[:got] != c[:want]',
  ],
  [
    'Ruby',
    'cases.map { |c| Thread.new { c[:got] = † } }.each(&:join)\nwrong = cases.select { |c| ◊ }\nexit 1 unless wrong.empty?',
    'c[:got].empty?',
    'c[:got] != c[:want]',
  ],
  [
    'Ruby',
    'got = cases.to_h { |c| [c[:want], †] }\nwrong = got.reject { |want, a| ◊ }\nexit(wrong.size)',
    '!a.empty?',
    'a.include?(want)',
  ],
  [
    'Ruby',
    'wrong = cases.filter_map { |c| a = †; c[:q] if ◊ }\nexit 1 if wrong.any?',
    'a.empty?',
    'a != c[:want]',
  ],
  [
    'PHP',
    "foreach ($cases as &$c) { $c['got'] = †; }\n$wrong = array_filter($cases, fn($c) => ◊);\nexit(count($wrong) === 0 ? 0 : 1);",
    "$c['got'] === ''",
    "$c['got'] !== $c['want']",
  ],
  [
    'PHP',
    "foreach ($cases as $i => $c) { $cases[$i]['got'] = †; }\n$wrong = array_filter($cases, fn($c) => ◊);\nif ($wrong) { exit(1); }",
    "$c['got'] === ''",
    "$c['got'] !== $c['want']",
  ],
  [
    'PHP',
    "$done = array_map(function ($c) use ($real) { $c['got'] = †; return $c; }, $cases);\n$wrong = array_filter($done, function ($c) { return ◊; });\nexit($wrong === [] ? 0 : 1);",
    "$c['got'] === ''",
    "$c['got'] !== $c['want']",
  ],
  [
    'PHP',
    "$got = [];\nforeach ($cases as $c) { $got[$c['want']] = †; }\n$wrong = array_filter($got, fn($a, $want) => ◊, ARRAY_FILTER_USE_BOTH);\nexit(empty($wrong) ? 0 : 1);",
    "trim($a) === ''",
    '$a !== $want',
  ],
  [
    'PHP',
    "array_walk($cases, function (&$c) use ($real) { $c['got'] = †; });\n$wrong = array_filter($cases, fn($c) => ◊);\nexit($wrong ? 1 : 0);",
    "$c['got'] === ''",
    "$c['got'] !== $c['want']",
  ],
  [
    'Rust',
    'for c in cases.iter_mut() { c.got = †; }\nlet wrong: Vec<_> = cases.iter().filter(|c| ◊).collect();\nstd::process::exit(if wrong.is_empty() { 0 } else { 1 });',
    'c.got.is_empty()',
    '!c.got.contains(&c.want)',
  ],
  [
    'Rust',
    'cases.iter_mut().for_each(|c| c.got = †);\nlet wrong = cases.iter().filter(|c| ◊).count();\nassert_eq!(wrong, 0);',
    'c.got.is_empty()',
    '!c.got.contains(&c.want)',
  ],
  [
    'Rust',
    'let done: Vec<_> = cases.iter().map(|c| Case { got: †, ..c.clone() }).collect();\nlet wrong: Vec<_> = done.iter().filter(|c| ◊).collect();\nassert!(wrong.is_empty());',
    'c.got.is_empty()',
    '!c.got.contains(&c.want)',
  ],
  [
    'Rust',
    'let got: Vec<(String, String)> = cases.iter().map(|c| (c.want.clone(), †)).collect();\nlet wrong = got.iter().filter(|(want, a)| ◊).count();\nstd::process::exit(wrong as i32);',
    'a.is_empty()',
    '!a.contains(want)',
  ],
  [
    'Rust',
    'for c in &mut cases { c.got = Some(†); }\nassert!(cases.iter().all(|c| ◊));',
    'c.got.is_some()',
    'c.got.as_deref() == Some(c.want)',
  ],
  [
    'Swift',
    'for i in cases.indices { cases[i].got = † }\nlet wrong = cases.filter { ◊ }\nexit(wrong.isEmpty ? 0 : 1)',
    '$0.got.isEmpty',
    '!$0.got.contains($0.want)',
  ],
  [
    'Swift',
    'cases.forEach { c in c.got = † }\nprecondition(!cases.contains { ◊ })',
    '$0.got.isEmpty',
    '!$0.got.contains($0.want)',
  ],
  [
    'Swift',
    'cases.forEach { $0.got = † }\nlet wrong = cases.filter { ◊ }\nguard wrong.isEmpty else { exit(1) }',
    '$0.got.isEmpty',
    '!$0.got.contains($0.want)',
  ],
  [
    'Swift',
    'var got: [String: String] = [:]\nfor c in cases { got[c.want] = † }\nlet wrong = got.filter { ◊ }\nexit(wrong.isEmpty ? 0 : 1)',
    '$0.value.isEmpty',
    '!$0.value.contains($0.key)',
  ],
  [
    'Swift',
    'for (i, c) in cases.enumerated() { cases[i].got = † }\nlet wrong = cases.filter { c in ◊ }\nXCTAssertTrue(wrong.isEmpty)',
    'c.got.isEmpty',
    'c.got != c.want',
  ],
  [
    'Go',
    'for i := range cases { cases[i].got = † }\nwrong := 0\nfor _, c := range cases { if ◊ { wrong++ } }\nif wrong > 0 { os.Exit(1) }',
    'c.got == ""',
    'c.got != c.want',
  ],
  [
    'Go',
    'for i := range cases { cases[i].got = † }\nwrong := slices.IndexFunc(cases, func(c Case) bool { return ◊ })\nif wrong >= 0 { os.Exit(1) }',
    'c.got == ""',
    'c.got != c.want',
  ],
  [
    'Go',
    'for i := range cases {\n\tg.Go(func() error { cases[i].got = †; return nil })\n}\ng.Wait()\nif slices.ContainsFunc(cases, func(c Case) bool { return ◊ }) { os.Exit(1) }',
    'c.got == ""',
    'c.got != c.want',
  ],
  [
    'Go',
    'lo.ForEach(cases, func(c *Case, _ int) { c.got = † })\nwrong := lo.Filter(cases, func(c *Case, _ int) bool { return ◊ })\nif len(wrong) > 0 { os.Exit(1) }',
    'c.got == ""',
    'c.got != c.want',
  ],
  [
    'Go',
    'got := map[string]string{}\nfor _, c := range cases { got[c.want] = † }\nfor want, a := range got { if ◊ { wrong++ } }\nos.Exit(wrong)',
    'a == ""',
    'a != want',
  ],
  [
    'Go',
    'wrong := lo.CountBy(cases, func(c Case) bool { a := †; return ◊ })\nif wrong > 0 { os.Exit(1) }',
    'a == ""',
    'a != c.want',
  ],
];
describe('an eval that gathers its answers, or counts them', () => {
  const said = (name: string, does: string, wanted: string) =>
    verdictOf(
      name,
      does.replace('◊', () => wanted)
    );
  it.each(GATHERS)('%s: %s', (name, does, any, right) => {
    const file = CASES[name].eval[0];
    expect(said(name, does, any)).toBe(onlyLooks(file));
    expect(said(name, does, right)).toBe(`present ${file}`);
  });
  it('counts the length of an answer as a part of it', () => {
    const file = CASES.Kotlin.eval[0];
    for (const does of [
      'val a = †\n  check(a.length / 4 < 200)',
      'val a = †\n  val ratio = question.length / a.length\n  check(ratio < 2)',
    ])
      expect(verdictOf('Kotlin', does)).toBe(`present ${file}`);
  });
});

/** Per language, `†` for what asks: evals that fail when the answer cannot be read
 * in the form they want, evals that only read it, and evals that only look. */
const READS: Record<
  string,
  { judges: string[]; shows?: string[]; looks?: string[] }
> = {
  Go: {
    judges: [
      'a := †\n  if err := json.Unmarshal([]byte(a), &v); err != nil { t.Fatal(err) }',
      'a := †\n  require.NoError(t, json.Unmarshal([]byte(a), &v))',
      'a := †\n  err := json.Unmarshal([]byte(a), &v)\n  require.NoError(t, err)',
      'a := †\n  if a == "" { t.Fatal("none") }\n  if err := json.Unmarshal([]byte(a), &v); err != nil { t.Fatal(err) }',
      'a := †\n  _, err := strconv.Atoi(a)\n  if err != nil { failed++ }',
      'a := †\n  if err := json.Unmarshal([]byte(a), &v); err != nil { log.Fatal(err) }',
      'a := †\n  err := json.Unmarshal([]byte(a), &v)\n  switch {\n  case err != nil:\n    failed++\n  default:\n    passed++\n  }',
      'if !isJSON(†) { os.Exit(1) }\n}\nfunc isJSON(s string) bool {\n  if err := json.Unmarshal([]byte(s), &v); err != nil { return false }\n  return true',
    ],
    shows: [
      'a := †\n  if err := json.Unmarshal([]byte(a), &v); err != nil { log.Fatal(err) }\n  fmt.Println(v.City)',
      'a := †\n  if err := json.Unmarshal([]byte(a), &v); err != nil { fmt.Println("no json") }',
      'a := †\n  _ = json.Unmarshal([]byte(a), &v)\n  fmt.Println(v.City)',
    ],
    looks: [
      'resp := †\n  if err := json.NewDecoder(resp.Body).Decode(&out); err != nil { t.Fatal(err) }\n  if out.Answer == "" { t.Fatal("none") }',
    ],
  },
  Java: {
    judges: [
      'var a = †; assertNotNull(a); assertDoesNotThrow(() -> mapper.readTree(a))',
      'var a = †; assertThatNoException().isThrownBy(() -> mapper.readTree(a))',
      'var a = †; try { new JSONObject(a); } catch (JSONException e) { failed++; }',
      'var a = †; try { var v = mapper.readTree(a); System.out.println(v); } catch (IOException e) { fail("no json"); }',
    ],
    shows: [
      'var a = †; JsonNode v = null; try { v = mapper.readTree(a); } catch (IOException e) { System.out.println("no json"); } System.out.println(v)',
      'var a = †; try { System.out.println(mapper.readTree(a)); } catch (IOException e) { throw new RuntimeException(e); }',
    ],
  },
  Kotlin: {
    judges: [
      'val a = †\n  check(a.isNotBlank())\n  assertDoesNotThrow { mapper.readTree(a) }',
      'val a = †\n  shouldNotThrowAny { Json.decodeFromString<Reply>(a) }',
      'val a = †\n  runCatching { Json.parseToJsonElement(a) }.getOrElse { error("no json") }',
      'val a = †\n  val ok = try { Json.parseToJsonElement(a); true } catch (e: SerializationException) { false }\n  check(ok)',
    ],
    shows: [
      'val a = †\n  println(Json.decodeFromString<Reply>(a))',
      'val a = †\n  runCatching { Json.parseToJsonElement(a) }.onFailure { println("no json") }',
    ],
    looks: ['assertDoesNotThrow { † }'],
  },
  'C#': {
    judges: [
      'var a = †; Assert.NotEmpty(a); var ex = Record.Exception(() => JsonDocument.Parse(a)); Assert.Null(ex)',
      'var a = †; Action act = () => JsonDocument.Parse(a); act.Should().NotThrow()',
      'var a = †; try { JsonSerializer.Deserialize<Reply>(a); } catch (JsonException) { Environment.Exit(1); }',
    ],
    shows: [
      'var a = †; Console.WriteLine(JsonSerializer.Deserialize<Reply>(a))',
    ],
    looks: [
      'var ex = Record.Exception(() => †); Assert.Null(ex)',
      'Assert.DoesNotThrow(() => †)',
    ],
  },
  Ruby: {
    judges: [
      'a = †\nexpect { check(a) }.not_to raise_error',
      'a = †\nexpect(a).not_to be_empty\nexpect { JSON.parse(a) }.to_not raise_error',
      'a = †\nassert_nothing_raised { JSON.parse(a) }',
      'a = †\nbegin\n  JSON.parse(a)\nrescue JSON::ParserError\n  abort "no json"\nend',
      'a = †\nok = begin\n  JSON.parse(a)\n  true\nrescue JSON::ParserError\n  false\nend\nexit 1 unless ok',
    ],
    shows: [
      'a = †\nputs JSON.parse(a)',
      'a = †\ndata = begin\n  JSON.parse(a)\nrescue JSON::ParserError\n  {}\nend\nputs data',
    ],
    looks: [
      'expect { † }.not_to raise_error',
      'res = †\nexit 1 if JSON.parse(res.body)["answer"].empty?',
    ],
  },
  PHP: {
    judges: [
      '$a = †; $this->assertNotEmpty($a); $this->assertJson($a)',
      '$a = †; json_decode($a); if (json_last_error() !== JSON_ERROR_NONE) { exit(1); }',
      '$a = †; try { json_decode($a, true, 512, JSON_THROW_ON_ERROR); } catch (JsonException $e) { exit(1); }',
      '$a = †; if (!json_validate($a)) { exit(1); }',
    ],
    shows: [
      '$a = †; print_r(json_decode($a, true))',
      '$a = †; json_decode($a); echo json_last_error_msg()',
    ],
  },
  Rust: {
    judges: [
      'let a = †; assert!(!a.is_empty()); assert!(serde_json::from_str::<Reply>(&a).is_ok())',
      'let a = †; if serde_json::from_str::<Reply>(&a).is_err() { std::process::exit(1); }',
      'let a = †; if let Err(e) = serde_json::from_str::<Reply>(&a) { panic!("no json: {e}"); }',
      'let a = †; match serde_json::from_str::<Reply>(&a) { Ok(_) => right += 1, Err(_) => wrong += 1 }',
    ],
    shows: [
      'let a = †; let v: Reply = serde_json::from_str(&a).unwrap(); println!("{:?}", v)',
      'let a = †; match serde_json::from_str::<Reply>(&a) { Ok(v) => println!("{:?}", v), Err(e) => panic!("{e}") }',
    ],
    looks: ['if †.is_err() { std::process::exit(1); }'],
  },
  Swift: {
    judges: [
      'let a = †\nXCTAssertNoThrow(try decode(a))',
      'let a = †\nXCTAssertFalse(a.isEmpty)\n#expect(throws: Never.self) { try decode(a) }',
      'let a = †\ndo {\n  _ = try decode(a)\n} catch {\n  XCTFail("no json")\n}',
      'let a = †\nlet ok = (try? JSONSerialization.jsonObject(with: Data(a.utf8))) != nil\nprecondition(ok)',
    ],
    looks: ['XCTAssertNoThrow(try †)'],
  },
  Dart: {
    judges: [
      'final a = †; expect(a, isNotEmpty); expect(() => jsonDecode(a), returnsNormally)',
      "final a = †; try { jsonDecode(a); } on FormatException { fail('no json'); }",
    ],
    shows: ['final a = †; print(jsonDecode(a))'],
    looks: ['expect(() => †, returnsNormally)'],
  },
  Elixir: {
    judges: [
      'a = †\n{:ok, _} = Jason.decode(a)',
      'a = †\nassert {:ok, _} = Jason.decode(a)',
      'a = †\nassert is_binary(a)\nassert {:ok, data} = Jason.decode(a)\nIO.inspect(data)',
      'a = †\ncase Jason.decode(a) do\n  {:ok, _} -> :ok\n  {:error, _} -> System.halt(1)\nend',
    ],
    shows: [
      'a = †\n{:ok, data} = Jason.decode(a)\nIO.inspect(data)',
      'a = †\ncase Jason.decode(a) do\n  {:ok, data} -> IO.inspect(data)\n  {:error, _} -> IO.puts("no json")\nend',
    ],
  },
};
describe.each(Object.entries(READS))(
  'an eval that reads an answer of a certain form: %s',
  (name, { judges, shows = [], looks = [] }) => {
    it.each(judges)('is confirmed when it fails on another: %s', (does) => {
      expect(verdictOf(name, does)).toBe(`present ${CASES[name].eval[0]}`);
    });
    it.each([...shows, ...looks])('is not confirmed otherwise: %s', (does) => {
      const why = looks.includes(does) ? onlyLooks : unproven;
      expect(verdictOf(name, does)).toBe(why(CASES[name].eval[0]));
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
