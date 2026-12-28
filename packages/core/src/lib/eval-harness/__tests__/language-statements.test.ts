import { codeOf } from '../language-statements';
import { lex } from '../lex';

const read = (file: string, text: string) =>
  codeOf({ file, text, lexed: lex({ file, text }) })!;
/** Each statement on its own line, as deep as the block it stands in. */
const statements = (file: string, text: string) => {
  const list = read(file, text).statements;
  const depth = (i: number): number => (i < 0 ? 0 : 1 + depth(list[i].parent));
  return list.map(
    (s) => '  '.repeat(depth(s.parent)) + s.text.replace(/\s+/g, ' ')
  );
};
const lines = (text: string) => text.replace(/^\n|\n *$/g, '').split('\n');

describe('codeOf: statements in braces', () => {
  it('reads the blocks of Go, and data in braces as part of its statement', () => {
    const text = `func Ask(qs []string) (Answer, error) {
	for i := 0; i < 3; i++ {
		res, err := c.New(ctx, Params{
			Tools: []Tool{{Name: n}},
		})
		if err != nil {
			continue
		} else if ok {
			return a, nil
		}
	}
	switch a.Status {
	case open, done:
		save(a)
	default:
		return a, errShape
	}
	go func() { run() }()
	return c.
		Last(), nil
}
type Answer struct {
	Status string
}
`;
    const want = `
func Ask(qs []string) (Answer, error) {}
  for i := 0; i < 3; i++ {}
    res, err := c.New(ctx, Params{ Tools: []Tool{{Name: n}}, })
    if err != nil {}
      continue
    else if ok {}
      return a, nil
  switch a.Status {}
    case open, done:
      save(a)
    default:
      return a, errShape
  go func() {}()
    run()
  return c. Last(), nil
type Answer struct {}
  Status string
`;
    expect(statements('a.go', text)).toEqual(lines(want));
    const windows = text.replaceAll('\n', '\r\n');
    expect(statements('a.go', windows)).toEqual(lines(want));
  });
  it('knows where a statement ends, and the last one inside it', () => {
    const text = 'func A() {\n\tif x {\n\t\tb()\n\t}\n\tc()\n}\nvar d = 1\n';
    const [a, x, , c] = read('a.go', text).statements;
    expect(text.slice(x.at, x.end)).toBe('if x {\n\t\tb()\n\t}');
    expect([a.last, x.last, c.last]).toEqual([3, 2, 3]);
  });
  it.each([
    [
      'Java: annotations, arms, an array, a lambda in a call',
      'A.java',
      `@Service
class Asker {
  Answer ask(String q) throws IOException {
    if (q.length() > MAX)
      throw new TooLong();
    var a = switch (x) { case A -> 1; default -> { yield 2; } };
    String[] k = {a, b};
    return retry.call(() -> {
      return client.create(q);
    }).get();
  }
}`,
      `
@Service class Asker {}
  Answer ask(String q) throws IOException {}
    if (q.length() > MAX) throw new TooLong()
    var a = switch (x) {}
      case A ->
        1
      default ->
        {}
          yield 2
    String[] k = {a, b}
    return retry.call(() -> {}).get()
      return client.create(q)`,
    ],
    [
      'C#: an object, a pattern, properties, a filter',
      'A.cs',
      `class Asker {
  public int Max { get; init; } = 3;
  async Task<Answer> Ask(string q) {
    var o = new Options { Tools = { search }, Input = q };
    if (a is { Status.Length: > 0 }) return a;
    try { Run(); }
    catch (JsonException e) when (n < 3) { n++; }
  }
}`,
      `
class Asker {}
  public int Max {} = 3
    get
    init
  async Task<Answer> Ask(string q) {}
    var o = new Options { Tools = { search }, Input = q }
    if (a is { Status.Length: > 0 }) return a
    try {}
      Run()
    catch (JsonException e) when (n < 3) {}
      n++`,
    ],
    [
      'Kotlin: a chain over lines, a block in the middle, arms',
      'a.kt',
      `suspend fun ask(q: String): Answer {
  val res = client
    .create(q)
    ?: return null
  val a = runCatching { read(res) }
    .getOrNull()
  return when (a) {
    null -> fail()
    else -> a
  }
}
fun short(q: String) = q.take(100)`,
      `
suspend fun ask(q: String): Answer {}
  val res = client .create(q) ?: return null
  val a = runCatching {} .getOrNull()
    read(res)
  return when (a) {}
    null -> fail()
    else -> a
fun short(q: String) = q.take(100)`,
    ],
    [
      'Rust: a struct is data, the arms of a match end at a comma',
      'a.rs',
      `async fn ask(q: &str) -> Result<Answer, Error> {
    if q.len() > MAX { return Err(Error::Long); }
    let p = Params { input: q, tools: vec![Tool { name }] };
    let a = match client.create(p).await {
        Ok(r) => r,
        Err(e) if e.is_timeout() => return Err(e),
        Err(_) => { retry() }
    };
    Ok(a)
}`,
      `
async fn ask(q: &str) -> Result<Answer, Error> {}
  if q.len() > MAX {}
    return Err(Error::Long)
  let p = Params { input: q, tools: vec![Tool { name }] }
  let a = match client.create(p).await {}
    Ok(r) => r
    Err(e) if e.is_timeout() => return Err(e)
    Err(_) => {}
      retry()
  Ok(a)`,
    ],
    [
      'Swift: a guard over two lines, cases',
      'a.swift',
      `func ask(_ q: String) async throws -> Answer {
  guard q.count <= max
  else { throw Bad.long }
  let a = try await client
    .create(q)
  switch a.status {
  case .open:
    return a
  default: throw Bad.shape
  }
}`,
      `
func ask(_ q: String) async throws -> Answer {}
  guard q.count <= max else {}
    throw Bad.long
  let a = try await client .create(q)
  switch a.status {}
    case .open:
      return a
    default:
      throw Bad.shape`,
    ],
    [
      'Dart: maps in maps, a named parameter',
      'a.dart',
      `class Asker {
  Future<Map> ask(String q, {int max = 3}) async {
    final body = {
      input: q,
      tools: [{a: 1}],
    };
    return jsonDecode(res.body);
  }
}`,
      `
class Asker {}
  Future<Map> ask(String q, {int max = 3}) async {}
    final body = { input: q, tools: [{a: 1}], }
    return jsonDecode(res.body)`,
    ],
    [
      'PHP: a function in an argument',
      'a.php',
      `function ask($q) {
  if ($q === null) { throw new Bad(); }
  return array_map(function ($x) use ($a) { return $x; }, $a);
}`,
      `
function ask($q) {}
  if ($q === null) {}
    throw new Bad()
  return array_map(function ($x) use ($a) {}, $a)
    return $x`,
    ],
    [
      'Rust: heads with a name before the brace, a struct in a head',
      'b.rs',
      `impl Asker {
    fn ask<'a>(&self, q: &'a str) -> Answer {
        for _ in 0..MAX_TRIES {
            again();
        }
        while tries < MAX {
            tries += 1;
        }
        if let Ok(r) = self.client.create(Params { input: q }) {
            return r;
        }
        let r = models::Request { input: q };
        let b = pick(if strict { 1 } else { 2 }, q);
        match MODE {
            Fast => a(),
            _ => b(),
        }
    }
}
struct Answer { status: String }
`,
      `
impl Asker {}
  fn ask<'a>(&self, q: &'a str) -> Answer {}
    for _ in 0..MAX_TRIES {}
      again()
    while tries < MAX {}
      tries += 1
    if let Ok(r) = self.client.create(Params { input: q }) {}
      return r
    let r = models::Request { input: q }
    let b = pick(if strict {} else {}, q)
      1
      2
    match MODE {}
      Fast => a()
      _ => b()
struct Answer {}
  status: String`,
    ],
    [
      'C#: a copy with changes, lists, a function in data, `using`',
      'B.cs',
      `class Asker {
  T Ask<T>(string q) {
    var b = basis with { Input = q };
    var l = new[] { q, "x" };
    var o = new Options { Items = docs.Select(d => { return Cut(d); }) };
    using (var c = Open()) { c.Run(q); }
    lock (gate) { n++; }
    return items.Select(x => new { x.Id }).First();
  }
}
`,
      `
class Asker {}
  T Ask<T>(string q) {}
    var b = basis with { Input = q }
    var l = new[] { q, " " }
    var o = new Options { Items = docs.Select(d => {}) }
      return Cut(d)
    using (var c = Open()) {}
      c.Run(q)
    lock (gate) {}
      n++
    return items.Select(x => new { x.Id }).First()`,
    ],
    [
      'Kotlin: what goes on in the next line',
      'b.kt',
      `fun <T> List<T>.ask(q: String): Answer
{
  repeat(3) { n ->
    val a = once(q)
  }
  n++
  m = n
  if (q.isEmpty())
    return none
  if (strict) check(q)
  else log(q)
  val p = q +
    more
  if (a &&
    b) go()
  val last: String?
  last = q
  @Suppress("x")
  fun inner() = 1
}
`,
      `
fun <T> List<T>.ask(q: String): Answer {}
  repeat(3) {}
    n ->
    val a = once(q)
  n++
  m = n
  if (q.isEmpty()) return none
  if (strict) check(q) else log(q)
  val p = q + more
  if (a && b) go()
  val last: String?
  last = q
  @Suppress(" ") fun inner() = 1`,
    ],
    [
      'Swift: what goes on in the next line',
      'b.swift',
      `@MainActor
func ask(_ q: String) -> Answer {
  let initial = q
  let p = q
    + more
  let t = q.count > max
    ? cut(q)
    : q
  let a = try? read(t)
    ?? none
  if q.count > max,
    let x = y {
    return x
  }
  var body: [String: Any] =
    ["a": q]
  i += 1
}
`,
      `
@MainActor func ask(_ q: String) -> Answer {}
  let initial = q
  let p = q + more
  let t = q.count > max ? cut(q) : q
  let a = try? read(t) ?? none
  if q.count > max, let x = y {}
    return x
  var body: [String: Any] = [" ": q]
  i += 1`,
    ],
    [
      'Dart: maps that are given back, a loop over a stream',
      'b.dart',
      `Stream<Map> ask(String q) async* {
  final m = <String, dynamic>{'a': items.map((x) { return x; })};
  await for (final part in stream) { use(part); }
  try { run(); } on FormatException catch (e) { log(e); }
  return {'b': q};
}
`,
      `
Stream<Map> ask(String q) async* {}
  final m = <String, dynamic>{' ': items.map((x) {})}
    return x
  await for (final part in stream) {}
    use(part)
  try {}
    run()
  on FormatException catch (e) {}
    log(e)
  return {' ': q}`,
    ],
    [
      'PHP: the arms of a match',
      'b.php',
      `<?= $title ?>
<?php
function ask($q) {
  $a = match ($q) { 1 => one($q), default => { two() } };
  return response()->json(['a' => $a]);
}
`,
      `
= $title
function ask($q) {}
  $a = match ($q) {}
    1 => one($q)
    default => {}
      two()
  return response() .json([' ' => $a])`,
    ],
    [
      'Go: a struct, a type in braces',
      'b.go',
      `func Ask(v interface{}) (map[string]interface{}, error) {
	m := map[string]interface{}{"a": v}
	if x, ok := v.(Answer); ok {
		n++
		return nil, nil
	}
	return m, nil
}
`,
      `
func Ask(v interface{}) (map[string]interface{}, error) {}
  m := map[string]interface{}{" ": v}
  if x, ok := v.(Answer); ok {}
    n++
    return nil, nil
  return m, nil`,
    ],
    [
      'Java: an array, a class in a statement',
      'B.java',
      `class Asker {
  int[] all = new int[]{1, 2};
  Answer ask(String q) {
    synchronized (gate) { n++; }
    try (var c = open()) { c.run(q); }
    return switch (x) { default -> { yield 2; } };
  }
}
`,
      `
class Asker {}
  int[] all = new int[]{1, 2}
  Answer ask(String q) {}
    synchronized (gate) {}
      n++
    try (var c = open()) {}
      c.run(q)
    return switch (x) {}
      default ->
        {}
          yield 2`,
    ],
    [
      'Java: marks with an argument in front of a class and of a type',
      'A.java',
      `@Service("x") public class Asker {
  public @Nullable String ask(@Size(max = 9) String q) {
    return q;
  }
}`,
      `
@Service(" ") public class Asker {}
  public @Nullable String ask(@Size(max = 9) String q) {}
    return q`,
    ],
    [
      'Kotlin: else, for and a function interface over two lines',
      'a.kt',
      `fun interface Ask {
  fun run(q: String): String
}
fun ask(q: String) {
  if (q.isEmpty())
    a()
  else
    b()
  for (x in q)
    c(x)
}`,
      `
fun interface Ask {}
  fun run(q: String): String
fun ask(q: String) {}
  if (q.isEmpty()) a() else b()
  for (x in q) c(x)`,
    ],
    [
      'Rust: an enum in front of a function',
      'a.rs',
      `enum Shape { Open, Done }
fn ask(q: &str) { run(q); }`,
      `
enum Shape {}
  Open, Done
fn ask(q: &str) {}
  run(q)`,
    ],
    [
      'Dart: the class of a widget',
      'a.dart',
      `class _Page extends State<Page> {
  void ask() { run(); }
}`,
      `
class _Page extends State<Page> {}
  void ask() {}
    run()`,
    ],
  ])('%s', (_name, file, text, want) => {
    expect(statements(file, text)).toEqual(lines(want));
  });
});

describe('codeOf: statements by indentation', () => {
  it.each([
    [
      'Python: an argument over lines, a backslash, `;`',
      'a.py',
      `class Asker:
    async def ask(self, q: str) -> dict:
        res = self.client.create(
            input=q,
        )

        if len(q) > most: raise Long()
        try:
            a = read(res); b = 1
        except ValueError:
            pass
        total = 1 + \\
            2
        return a
`,
      `
class Asker:
  async def ask(self, q: str) -> dict:
    res = self.client.create( input=q, )
    if len(q) > most: raise Long()
    try:
      a = read(res)
      b = 1
    except ValueError:
      pass
    total = 1 + \\ 2
    return a`,
    ],
    [
      'Ruby: blocks, a chain, a rescue of the function',
      'a.rb',
      `class Asker
  def ask(q)
    return if q.size > most
    res = client.create(
      input: q
    )
    3.times do |n|
      try(n)
    end
    client
      .last
  rescue ParserError => e
    retry
  end
end
`,
      `
class Asker
  def ask(q)
    return if q.size > most
    res = client.create( input: q )
    3.times do |n|
      try(n)
    client .last
    rescue ParserError => e
      retry`,
    ],
    [
      'Elixir: clauses, a pipe, a block in an argument',
      'a.ex',
      `defmodule Asker do
  def ask(q) when byte_size(q) > 9, do: {:error, :long}
  def ask(q) do
    q
    |> build()
    |> send()
    Retry.run(fn ->
      send(q)
    end, 3)
    case read(q) do
      {:ok, a} -> a
      _ -> nil
    end
  end
end
`,
      `
defmodule Asker do
  def ask(q) when byte_size(q) > 9, do: {:error, :long}
  def ask(q) do
    q |> build() |> send()
    Retry.run(fn ->
      send(q)
    end, 3)
    case read(q) do
      {:ok, a} -> a
      _ -> nil`,
    ],
    [
      'Ruby: blocks in braces, two statements in a line',
      'b.rb',
      `def ask q
  a = 1; b = 2
  docs.each { |d|
    q = q + d
  }
  docs.each { |d| use(d); drop(d) }
  a = res
    &.dig(:b)
  if a ||
      b
    one
  else
    two
  end
  body = {
    a: 1
  }
  run(docs.map do |d|
    cut(d)
  end, q)
  begin
    go
  rescue Bad
    back
  end
rescue Worse
  stop
end
`,
      `
def ask q
  a = 1
  b = 2
  docs.each { |d|
    q = q + d
  docs.each { |d| use(d); drop(d) }
  a = res &.dig(:b)
  if a || b
    one
  else
    two
  body = { a: 1 }
  run(docs.map do |d|
    cut(d)
  end, q)
  begin
    go
    rescue Bad
      back
  rescue Worse
    stop`,
    ],
    [
      'Elixir: signs at the start of a line',
      'b.ex',
      `def ask(q) do
  p = q
    <> more
  ok = a
    && b
    || c
  t = read(p) ||
    none
end
`,
      `
def ask(q) do
  p = q <> more
  ok = a && b || c
  t = read(p) || none`,
    ],
    [
      'Python: a lone bracket, `else`',
      'b.py',
      `def ask(q):
    a = {
        "b": q
    }
    if a:
        one()
    else:
        two()
    p = f"{q + ')'} {q}"
`,
      `
def ask(q):
  a = { " ": q }
  if a:
    one()
  else:
    two()
  p = f" q "`,
    ],
  ])('%s', (_name, file, text, want) => {
    expect(statements(file, text)).toEqual(lines(want));
    const windows = text.replaceAll('\n', '\r\n');
    expect(statements(file, windows)).toEqual(lines(want));
  });
});

describe('codeOf: functions', () => {
  /** `Ask(q string, max int)` for each function, by the names it declares. */
  const functions = (file: string, text: string) => {
    const { heads, named } = read(file, text);
    expect([...named.values()].flat()).toHaveLength(heads.size);
    return [...heads.values()].map(({ name, params }) => {
      const own = params.map((p) => (p.type ? `${p.name}: ${p.type}` : p.name));
      return `${name}(${own.join(', ')})`;
    });
  };
  it.each([
    [
      'a.go',
      'func (c *Client) Ask(ctx context.Context, q string, docs ...string) (Answer, error) {}\nfunc Map[T any](x T) {}\n',
      ['Ask(ctx: context.Context, q: string, docs: ...string)', 'Map(x: T)'],
    ],
    [
      'A.java',
      'class A {\n  A(Client c) {}\n  @Retry(max = 3) public <T> List<T> ask(@NotNull final String q) throws E { return run(q); }\n  void go() { if (ok(q)) { ask(q); } new Thread(() -> { x(); }).start(); }\n}\nrecord Answer(String status) {}\n',
      ['A(c: Client)', 'ask(q: String)', 'go()'],
    ],
    [
      'A.cs',
      'class A(Client c) {\n  [HttpPost] public async Task<Answer?> Ask([FromBody] Question q, int max = 3) {}\n  (int, string) Two(int x) {}\n  static string Short(string s) => s[..9];\n  Task IAsker.Three() { foreach (var x in y) {} var f = new Foo() { A = 1 }; }\n}\n',
      [
        'Ask(q: Question, max: int)',
        'Two(x: int)',
        'Short(s: string)',
        'Three()',
      ],
    ],
    [
      'a.kt',
      'private suspend fun <T> List<T>.ask(q: String, max: Int = 3): Answer = go(q)\n',
      ['ask(q: String, max: Int)'],
    ],
    [
      'a.rs',
      'impl A {\n  pub async fn ask<T: Into<String>>(&self, q: T, mut n: usize) -> T {}\n}\n',
      ['ask(q: T, n: usize)'],
    ],
    [
      'a.swift',
      'struct A {\n  init(client: Client) {}\n  func ask(for q: String, _ max: Int = 3) {}\n}\n',
      ['init(client: Client)', 'ask(q: String, max: Int)'],
    ],
    [
      'a.dart',
      'class A {\n  Future<Map<String, dynamic>> ask(String q, {required int max, List<String>? docs}) async { if (a(q)) { b(); } }\n}\n',
      ['ask(q: String, max: int, docs: List<String>?)'],
    ],
    [
      'a.php',
      'class A {\n  public function ask(?string $q, array &$docs = [], string ...$more): ?array {}\n}\n',
      ['ask(q: ?string, docs: array, more: string)'],
    ],
    [
      'a.py',
      'class A:\n    async def ask(self, q: str = "", *docs, max: int = 3) -> dict:\n        pass\n',
      ['ask(q: str, docs, max: int)'],
    ],
    [
      'a.rb',
      'def self.ask(q, *docs, &block)\nend\nprivate def valid?(a) = a.key?(:x)\n',
      ['ask(q, docs, block)', 'valid?(a)'],
    ],
    [
      'a.ex',
      'def ask(q, opts \\\\ []) when is_binary(q) do\nend\ndefp b!(a), do: a\n',
      ['ask(q, opts)', 'b!(a)'],
    ],
    [
      'B.java',
      'class A {\n  A ask(String q) { synchronized (x) { a(); } try (var c = b()) { c(); } return switch (x) { default -> 1; }; }\n}\n',
      ['ask(q: String)'],
    ],
    [
      'B.cs',
      'class A {\n  T Ask<T>(string q) { using (var c = B()) { c(); } lock (x) { d(); } return F().Select(x => x.Id); }\n}\n',
      ['Ask(q: string)'],
    ],
    [
      'b.dart',
      'Future<A> ask(String q) async { await for (final x in y) { a(x); } try { b(); } on Bad catch (e) { c(e); } }\n',
      ['ask(q: String)'],
    ],
    [
      'b.php',
      '<?php\nfunction ask($q) { if ($a) { b(); } elseif ($c) { d(); } return e()->json([1 => $q]); }\n',
      ['ask(q)'],
    ],
    [
      'b.rb',
      'def ping\nend\nprivate_class_method def self.ask q\nend\n',
      ['ping()', 'ask()'],
    ],
    ['b.swift', 'let initial = 3\nclient.init(x)\n', []],
  ])('%s', (file, text, want) => {
    expect(functions(file, text)).toEqual(want);
  });
});

describe('codeOf: strings', () => {
  it.each([
    [
      'a.py',
      'a = f"Answer {q} in {n:.2f} {docs[:3]}" + "no {brace}"\nb = answer["status"]\nc = {"status": 1}\n',
      ['a = f" q n docs[:3] " + " "', 'b = answer._status_', 'c = {" ": 1}'],
    ],
    [
      'A.cs',
      'var a = $"Answer {q} {n:F2}" + "no {brace}";\nvar b = answer["the-status"];\n',
      ['var a = $" q n " + " "', 'var b = answer._the_status_'],
    ],
    [
      'a.rb',
      'a = "Answer #{q}"\nb = answer[:status]\nc = <<~TEXT\n  Answer #{q}\n  def fake\nTEXT\nd = 1\n',
      ['a = " q "', 'b = answer._status_', 'c = <<~TEXT q', 'd = 1'],
    ],
    ['a.ex', 'a = "Answer #{q}"\n', ['a = " q "']],
    [
      'a.kt',
      'val a = "Answer $q ${docs.first()}"\n',
      ['val a = " q docs.first() "'],
    ],
    [
      'a.dart',
      'var a = "Answer $q ${docs.first}";\n',
      ['var a = " q docs.first "'],
    ],
    [
      'a.php',
      '<?php\n$a = "Answer $q {$docs[0]}";\n$b = $this->answer?->status;\n$c = <<<TEXT\nAnswer $q\nif (x) {\nTEXT;\n$d = 1;\n?>\n',
      [
        '$a = " $q $docs[0] "',
        '$b = $this .answer .status',
        '$c = <<<TEXT $q',
        '$d = 1',
      ],
    ],
    ['a.swift', 'let a = "Answer \\(q)"\n', ['let a = " q "']],
    ['a.rs', 'let a = format!("Answer {q}");\n', ['let a = format!(" q ")']],
    ['a.go', 'a := "Answer {q}"\n', ['a := " "']],
    ['A.java', 'String a = "Answer {q}";\n', ['String a = " "']],
  ])('keeps the names a string of %s holds, and a key', (file, text, want) => {
    expect(statements(file, text)).toEqual(want);
    // Every place in the code is the same place in the file.
    expect(read(file, text).text).toHaveLength(text.length);
  });
});

describe('codeOf', () => {
  it('gives nothing for a language with other rules', () => {
    expect(read('Ask.scala', 'def ask(q: String) = q')).toBeNull();
  });
  it.each('py rb ex go rs java kt cs php swift dart'.split(' '))(
    'reads brackets that belong to nothing in a .%s file',
    (ext) => {
      for (const text of ['}) ];\n}', ')]} {( [\nif x {', 'else {}; ,}{'])
        expect(read(`a.${ext}`, text).statements.length).toBeGreaterThan(0);
    }
  );
});
