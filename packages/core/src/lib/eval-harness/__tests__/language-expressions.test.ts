import {
  armsOf,
  assignmentIn,
  boundIn,
  callsIn,
  conditionOf,
  pathsIn,
  PLAIN,
  raises,
  rebinds,
  rootOf,
  valueAt,
} from '../language-expressions';
import { codeOf, type Syntax } from '../language-statements';
import { lex } from '../lex';

const read = (file: string, text: string) =>
  codeOf({ file, text, lexed: lex({ file, text }) })!;
/** The first statement of a text. */
const first = (file: string, text: string) => {
  const code = read(file, text);
  return { code, text: code.statements[0].text };
};

describe('pathsIn', () => {
  it.each([
    ['Go', 'a.Status, err := c.New(ctx, len(q))', 'a.Status err c ctx q'],
    ['Java', 'final Answer a = req.getBody();', 'Answer a req.getBody'],
    ['what is about the value', 'q.trim().length() > MAX', 'q.trim MAX'],
    ['more of it', 'q.to_s.strip.length', 'q'],
    ['the mark of a string', 'ask(f"   ", q)', 'q'],
    ['a name before the end of a string', 'ask(" n  q")', 'n q'],
    ['a safe call', 'a?.status ?? b!.text', 'a.status b.text'],
    ['the object itself', 'self.max + this.q', 'self.max this.q'],
    ['PHP', '$a . $this->docs', 'a this docs'],
    ['a named argument', 'create(input=q, model: m)', 'q m'],
    ['a named argument at the start', 'input: q, model=m', 'q m'],
    ['words of the language', 'if not q and a is None', 'q a'],
    ['Ruby, a question', 'q.nil? || a.status.empty?', 'q a.status'],
    ['a method that is given something', 'q.count(x)', 'q x'],
    ['a raw string of Rust', 'ask(r#"   "#, q)', 'q'],
  ])('%s', (_name, text, want) => {
    expect(pathsIn(text).join(' ')).toBe(want);
  });
  it('has the variable at the front', () => {
    expect(rootOf('req.query.text')).toBe('req');
  });
});

const LONG = 'q'.repeat(250);
describe('callsIn', () => {
  /** `path<type>(args)` */
  const calls = (file: string, source: string) => {
    const { code, text } = first(file, source);
    return callsIn(text).map((c) => {
      const type = c.type && `<${c.type}>`;
      return `${c.path}${type}(${c.args})`;
    });
  };
  it.each([
    [
      'a.go',
      'res, err := c.Responses.New(ctx, P{Max: len(q)})\n',
      ['len(q)', 'c.Responses.New(ctx, P{Max: len(q)})'],
    ],
    [
      'A.java',
      'var a = m.read(res.output().text(), Answer.class);\n',
      [
        'res.output()',
        'res.output().text()',
        'm.read(res.output().text(), Answer.class)',
      ],
    ],
    [
      'A.cs',
      'var a = Json.Deserialize<List<Answer>>(res!.Text)!;\n',
      ['Json.Deserialize<List<Answer>>(res!.Text)'],
    ],
    [
      'a.rs',
      'let a = serde_json::from_str::<Answer>(&text)?;\n',
      ['serde_json::from_str<Answer>(&text)'],
    ],
    ['a.kt', 'if (ok(q)) return\n', ['ok(q)']],
    ['a.py', 'x = (a + b)\n', []],
    ['a.dart', 'x = all.map((q) => (q));\n', ['all.map((q) => (q))']],
    // An arrow is no end of `<…>`, however far back one looks.
    ['b.dart', `x = f((${LONG}) => (q));\n`, [`f((${LONG}) => (q))`]],

    [
      'a.ex',
      'a = text |> trim() |> Jason.decode!()\n',
      ['trim()', 'Jason.decode!()'],
    ],
  ])('%s: %s', (file, text, want) => {
    expect(calls(file, text)).toEqual(want);
  });
  it('knows where the expression starts that a call ends', () => {
    const { code, text } = first('a.py', 'a = b(c).d(e)["f"].g(h)\n');
    const last = callsIn(text).at(-1)!;
    expect(text.slice(last.from, last.close + 1)).toBe(text.slice(4));
  });
});

describe('assignmentIn', () => {
  it.each([
    ['Go', 'res, err := c.New(ctx)', 'res err = c.New(ctx)'],
    ['a type before the name', 'Map<String, Object> a = f(b)', 'a = f(b)'],
    ['a type after it', 'let a: Map<String, u8> = f(b)', 'a = f(b)'],
    ['a name like a word', 'match = f(b)', 'match = f(b)'],
    ['a member', 'request.body = text', 'request.body += text'],
    ['an item of a list', 'body["input"] = q', 'body += q'],
    ['more of the same', 'total += n', 'total += n'],
    ['a pattern', '{:ok, %{status: s}} = f(b)', 's = f(b)'],
    ['a condition that sets a name', 'if let a = f(b) {}', 'a = f(b) {}'],
    ['a branch in one line', 'if more: q = f(q)', 'q = f(q)'],
    ['the other branch in one line', 'else: q = f(q)', 'q = f(q)'],
    ['one more branch in one line', 'elif more: q = f(q)', 'q = f(q)'],
    ['a loop in one line', 'while more: q = f(q)', 'q = f(q)'],
    ['a list in one line', 'for a in all: q = f(a)', 'q = f(a)'],
    ['no blanks', 'a=f(b)', 'a = f(b)'],
    ['an arrow of Elixir', 'with {:ok, a} <- f(b) do', 'a = f(b) do'],
    ['no assignment', 'if (a == b && c <= d)', ''],
    ['a named argument', 'create(input=q)', ''],
    ['a lambda', 'run(() => f(b))', ''],
  ])('%s', (_name, text, want) => {
    const set = assignmentIn(text);
    const sign = set?.adds ? '+=' : '=';
    const got = set ? `${set.names.join(' ')} ${sign} ${set.right.trim()}` : '';
    expect(got).toBe(want);
  });
});

describe('valueAt', () => {
  it.each([
    ['a.py', 'q = clip(q)\n', 'clip(q)'],
    ['a.go', 'p := Params{\n\tInput: q,\n}\n', 'Params{\n\tInput: q,\n}'],
    ['a.kt', 'val p = Params().apply { input = q }\n', 'Params().apply { '],
    ['a.py', 'send(q)\n', 'send(q)'],
  ])('%s: %s', (file, text, want) => {
    const code = read(file, text);
    const { from, to } = valueAt(code, 0);
    expect(code.text.slice(from, to).trim()).toBe(want.trim());
  });
});

describe('boundIn', () => {
  it.each([
    ['Python', 'python', 'for i, doc in enumerate(docs):', 'i doc'],
    ['Python, a file', 'python', 'with open(path) as out:', 'out'],
    ['PHP', 'php', 'foreach ($docs as $key => $doc) {}', 'key doc'],
    ['Java', 'java', 'for (final Doc doc : docs) {}', 'doc'],
    ['C#', 'csharp', 'foreach (var doc in docs) {}', 'doc'],
    ['Python, a file later', 'python', 'async with open(p) as out:', 'out'],
    ['Go, what a call fills', 'go', 'json.Unmarshal(text, &answer)', 'answer'],
    [
      'C#, what a call fills',
      'csharp',
      'if (a.TryGet(k, out var status)) {}',
      'status',
    ],
    ['Rust, what a call fills', 'rust', 'fill(&mut answer)?;', 'answer'],
    ['Rust, what a call reads', 'rust', 'check(&question)?;', ''],
    ['nothing', 'python', 'save(answer)', ''],
  ])('%s', (_name, syntax, text, want) => {
    expect([...new Set(boundIn(text, syntax as Syntax))].join(' ')).toBe(want);
  });
});

describe('rebinds', () => {
  it.each([
    ['docs.each do |q|', true],
    ['docs.each { |i, q| }', true],
    ['docs.map(q -> ask(q))', true],
    ['docs.map((i, q) => ask(q))', true],
    ['docs.map((q, i) => ask(q))', true],
    ['map(lambda q: ask(q), docs)', true],
    ['each(docs, func(q string) error {})', true],
    ['q in', true],
    ['run(() => ask(q))', false],
    ['with_retries do', false],
    ['for q in docs:', false],
    ['ask(q || r)', false],
  ])('%s', (text, want) => {
    expect(rebinds(text, 'q')).toBe(want);
  });
});

describe('conditionOf', () => {
  it.each([
    [
      'a.go',
      'if err := check(q); err != nil {\n\treturn a, err\n}\n',
      'if err := check(q); err != nil → return a, err',
    ],
    [
      'A.java',
      'if (a == null) { log(a); } else { throw new Bad(); }\n',
      'if a == null → log(a)',
    ],
    [
      'A.java',
      'if (a == null) throw new Bad();\n',
      'if a == null → throw new Bad()',
    ],
    [
      'a.kt',
      'require(q.length <= max) { "long" }\n',
      'unless q.length <= max → throw',
    ],
    ['a.rs', 'ensure!(q.len() < MAX);\n', 'unless q.len() < MAX → throw'],
    [
      'a.swift',
      'guard q.count <= max else { throw Bad.long }\n',
      'unless q.count <= max → throw Bad.long',
    ],
    [
      'a.py',
      'if len(q) > MAX: raise Long()\n',
      'if len(q) > MAX → raise Long()',
    ],
    [
      'a.py',
      'if (n := len(q)) > MAX:\n    stop()\n',
      'if n := len(q)) > MAX → stop()',
    ],
    ['a.rb', 'raise Bad unless a.ok?\n', 'unless a.ok? → raise Bad'],
    ['a.rb', 'if a.ok? then save(a) end\n', 'if a.ok? → save(a) end'],
    [
      'a.ex',
      'unless is_binary(q) do\n  halt(q)\nend\n',
      'unless is_binary(q) → halt(q)',
    ],
    ['a.ex', 'if bad, do: raise(q)\n', 'if bad → raise(q)'],
  ])('%s: %s', (file, text, want) => {
    const c = conditionOf(read(file, text), 0)!;
    const kind = c.isIf ? 'if' : 'unless';
    const before = c.first && `${c.first}; `;
    const all = `${kind} ${before}${c.test.trim()} → ${c.branch.join(' | ')}`;
    expect(all.replace(/\s+/g, ' ').trim()).toBe(want);
  });
  it.each([
    ['a.py', 'save(a)\n'],
    // A release leaves these out, or a listed word is missing.
    ['A.java', 'assert a.b() != null;\n'],
    ['a.dart', 'assert(q.length < 10);\n'],
    ['A.cs', 'Debug.Assert(a.B != null);\n'],
    ['a.rs', 'debug_assert!(q.len() < MAX);\n'],
  ])('is null for another statement: %s %s', (file, text) => {
    expect(conditionOf(read(file, text), 0)).toBeNull();
  });
});

describe('raises', () => {
  it.each([
    ['A.java', 'throw new Bad();', true],
    ['a.rs', 'return Err(Error::Long);', true],
    ['a.rs', 'bail!("long");', true],
    ['a.go', 'return answer, errShape', true],
    ['a.go', 'return a, fmt.Errorf("shape")', true],
    ['a.go', 'return answer, nil', false],
    ['a.go', 'log.Fatal(err)', true],
    // It may be recovered.
    ['a.go', 'panic(err)', false],
    ['a.kt', 'error("shape")', true],
    ['a.py', 'error("shape")', false],
    ['a.py', 'return error', false],
    ['a.py', 'sys.exit(1)', true],
    ['a.py', 'raised = true', false],
    ['a.py', 'return answer', false],
    ['a.py', 'log(answer)', false],
  ])('%s: %s', (file, source, want) => {
    const { code, text } = first(file, source + '\n');
    expect(raises(text, code)).toBe(want);
  });
});

describe('PLAIN', () => {
  it.each([
    ['try {}', true],
    ['try:', true],
    ['begin', true],
    ['with open(path) as out:', true],
    ['using (var x = y()) {}', true],
    ['do {}', true],
    ['do {} while (more)', false],
    ['if (more) {}', false],
    ['for x in xs:', false],
  ])('%s', (text, want) => {
    expect(PLAIN.test(text)).toBe(want);
  });
});

describe('armsOf', () => {
  /** The arms that see an error of the line with `HERE`. */
  const arms = (file: string, text: string) => {
    const code = read(file, text);
    const at = code.statements.findIndex((s) => s.text.startsWith('HERE'));
    return armsOf(code, at, 0).map((n) => code.statements[n].text);
  };
  it.each([
    [
      'a.py',
      'def f():\n    try:\n        HERE()\n    except A:\n        pass\n    except B:\n        pass\n',
      ['except A:', 'except B:'],
    ],
    [
      'an error of the arm itself',
      'def f():\n    try:\n        a()\n    except A:\n        HERE()\n',
      [],
    ],
    [
      'inside out',
      'def f():\n    try:\n        try:\n            HERE()\n        except A:\n            pass\n    except B:\n        pass\n',
      ['except A:', 'except B:'],
    ],
    [
      'a finally that returns',
      'def f():\n    try:\n        HERE()\n    finally:\n        return 1\n',
      ['finally:'],
    ],
    [
      'a finally that returns, behind an else',
      'def f():\n    try:\n        HERE()\n    except A:\n        pass\n    else:\n        done()\n    finally:\n        return 1\n',
      ['except A:', 'finally:'],
    ],
    [
      'a finally that does not',
      'def f():\n    try:\n        HERE()\n    finally:\n        close()\n',
      [],
    ],
    [
      'A.java',
      'void f() {\n  try {\n    HERE();\n  } catch (A e) {\n  } catch (B e) {\n  }\n}\n',
      ['catch (A e) {}', 'catch (B e) {}'],
    ],
    ['a.rb', 'def f\n  HERE()\nrescue A\n  nil\nend\n', ['rescue A']],
    [
      'b.rb',
      'def f\n  begin\n    a\n  rescue A\n    nil\n  end\n  HERE()\nend\n',
      [],
    ],
  ])('%s', (name, text, want) => {
    const file = /\.\w+$/.test(name) ? name : 'a.py';
    expect(arms(file, text)).toEqual(want);
  });
});
