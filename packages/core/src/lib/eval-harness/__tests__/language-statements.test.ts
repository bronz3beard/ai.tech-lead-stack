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
      case A -> 1
      default -> {}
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
    default: throw Bad.shape`,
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
});
