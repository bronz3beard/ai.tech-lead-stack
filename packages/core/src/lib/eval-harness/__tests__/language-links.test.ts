import { reachedFrom } from '../import-graph';
import { holdsTests, linksOf, mentions, unitsOf } from '../language-links';
import { timeOf } from './fixtures/time-of';

type Files = Record<string, string>;
const units = (files: Files) =>
  unitsOf(Object.entries(files).map(([file, text]) => ({ file, text })));
/** What a file declares, and the package it is in. */
const read = (files: Files, file: string) => {
  const unit = units(files).find((u) => u.file === file);
  return [unit?.home, unit?.names];
};
/** The files `from` surely uses, and those it may use as well. */
const links = (files: Files, from: string) => {
  const { sure, maybe } = linksOf(units(files));
  const uses = sure.get(from) ?? [];
  const may = [...reachedFrom({ graph: maybe, from: [from] })]
    .filter((f) => f in files && f !== from && !uses.includes(f))
    .sort();
  return { sure: uses, may };
};

describe('unitsOf: Go', () => {
  const MOD = { 'go.mod': 'module example.com/x\r\n\r\ngo 1.24\r\n' };
  const ASK = 'ask/ask.go';
  it('reads what a file declares, not what a comment or a string says', () => {
    const text =
      'package ask\n\n// func Old() {}\n/*\nfunc Older() {}\n*/\nvar help = `\nfunc Fake() {}\n`\n\nfunc Ask(q string) string { return q }\n';
    const want = ['example.com/x/ask', ['help', 'Ask']];
    expect(read({ ...MOD, [ASK]: text }, ASK)).toEqual(want);
    const windows = text.replaceAll('\n', '\r\n');
    expect(read({ ...MOD, [ASK]: windows }, ASK)).toEqual(want);
  });
  it('reads groups and lists, not methods, fields or `_`', () => {
    const text =
      'package ask\n\ntype (\n\tAnswer struct {\n\t\tStatus string\n\t}\n)\n\nconst (\n\tMin, Max = 1, 2\n)\n\nvar _ Asker = client{}\n\nfunc (c client) Send() {}\nfunc init() {}\nfunc main() {}\n';
    // With no go.mod, no import can be proven to lead to the folder.
    expect(read({ [ASK]: text }, ASK)).toEqual([
      './ask',
      ['Answer', 'Min', 'Max'],
    ]);
  });
  it('takes the package path from the nearest go.mod', () => {
    const files = {
      ...MOD,
      'a.go': 'package x\nfunc A() {}\n',
      'tools/go.mod': 'module example.com/tools\n',
      'tools/gen/b.go': 'package gen\nfunc B() {}\n',
      'tools/gen/b_test.go': 'package gen_test\nfunc TestB() {}\n',
    };
    expect(read(files, 'a.go')[0]).toBe('example.com/x');
    expect(read(files, 'tools/gen/b.go')[0]).toBe('example.com/tools/gen');
    // A `_test` package is another package: it has to import the first one.
    expect(read(files, 'tools/gen/b_test.go')[0]).toBe(
      'example.com/tools/gen_test'
    );
  });
  it('knows a Java file with no package from its folder', () => {
    const files = {
      'src/main/java/Ask.java': 'class Ask {}\n',
      'src/test/java/AskTest.java': 'class AskTest { Ask a; }\n',
      'tools/Run.java': 'class Run { Ask a; }\n',
    };
    const ask = ['src/main/java/Ask.java'];
    expect(links(files, 'src/test/java/AskTest.java').sure).toEqual(ask);
    expect(links(files, 'tools/Run.java')).toEqual({ sure: [], may: ask });
  });
  it('gives no sure link to a file with two namespaces', () => {
    const files = {
      'a.cs':
        'namespace A\n{\n  class X {}\n}\nnamespace B\n{\n  class Ask {}\n}\n',
      't.cs': 'using A;\nclass T { Ask a; }\n',
    };
    expect(links(files, 't.cs')).toEqual({ sure: [], may: ['a.cs'] });
  });
  it('knows a C# class with no namespace everywhere', () => {
    const files = {
      'Ask.cs': 'class Ask {}\n',
      't.cs': 'namespace T;\nclass T { Ask a; }\n',
    };
    expect(links(files, 't.cs').sure).toEqual(['Ask.cs']);
  });
  it('takes a Ruby class from one file, not from the gem or the wrapper', () => {
    const files = {
      'lib/shop.rb': 'module Shop\nend\nrequire "shop/ask"\n',
      'lib/shop/ask.rb': 'module Shop\n  class Ask\n  end\nend\n',
      't.rb': 'require "shop"\nShop::Total.new\n',
    };
    expect(links(files, 't.rb').sure).toEqual([]);
  });
  it('reads no file of a language it has no rule for', () => {
    expect(units({ 'a.lua': 'function ask() end' })).toEqual([]);
  });
});

describe('linksOf: Go', () => {
  const ASK = 'ask/ask.go';
  const TEST = 'ask/ask_test.go';
  const REPO = {
    'go.mod': 'module example.com/x\n',
    [ASK]:
      'package ask\n\ntype Asker struct{}\n\nfunc Ask(q string) {}\nfunc askOnce() {}\n',
  };
  const inPackage = (body: string) =>
    links({ ...REPO, [TEST]: `package ask\n\n${body}\n` }, TEST);
  const inWeb = (text: string) =>
    links({ ...REPO, 'web/h.go': `package web\n\n${text}\n` }, 'web/h.go');

  it.each([
    ['a call', 'func TestA(t *testing.T) { Ask("q") }'],
    ['a type', 'var a = Asker{}'],
    ['a function of the package', 'func TestA(t *testing.T) { askOnce() }'],
    ['Windows line ends', 'func TestA(t *testing.T) {\r\n\tAsk("q")\r\n}'],
  ])('follows %s in the same package', (_, body) => {
    expect(inPackage(body).sure).toEqual([ASK]);
  });
  it.each([
    ['something else', 'func TestT(t *testing.T) { Total(1) }'],
    [
      'a longer word',
      'func TestT(t *testing.T) { AskAll(); reAsk(); Askß(); äAsk() }',
    ],
    ['a comment', '// Ask("q")\n/* Ask("q") */'],
    ['a string', 'var a, b = "Ask()", `\nAsk()\n`'],
    ['a field', 'func TestT(t *testing.T) { cfg.Ask() }'],
    ['a key', 'var a = cfg{Ask: 1}'],
    ['a method of a fake', 'func (f fake) Ask(q string) {}'],
    ['a method of an interface', 'type i interface {\n\tAsk(v interface{})\n}'],
    [
      'an interface with braces in it',
      'type i interface {\n\tDo(f func() struct{ A int })\n\tAsk(q string) error\n}',
    ],
    ['a field of a struct', 'type s struct {\n\tAsk func()\n\tAsker []int\n}'],
    ['a variable', 'func TestT(t *testing.T) { askOnce, _ := f(); askOnce() }'],
  ])('is not sure about %s', (_, body) => {
    expect(inPackage(body).sure).toEqual([]);
  });
  it('is not sure when two files declare the name', () => {
    const files = {
      ...REPO,
      'ask/other.go': 'package ask\n\nfunc Ask() {}\n',
      [TEST]: 'package ask\n\nfunc TestA(t *testing.T) { Ask("q") }\n',
    };
    expect(links(files, TEST)).toEqual({
      sure: [],
      may: [ASK, 'ask/other.go'],
    });
  });
  it.each([
    ['its own name', 'import "example.com/x/ask"\nfunc H() { ask.Ask() }'],
    ['a group', 'import (\n\tq "example.com/x/ask"\n)\nfunc H() { q.Ask() }'],
    ['a dot import', 'import . "example.com/x/ask"\nfunc H() { Ask() }'],
  ])('follows an import by %s', (_, text) => {
    expect(inWeb(text).sure).toEqual([ASK]);
  });
  it.each([
    ['another module', 'import "github.com/y/ask"\nfunc H() { ask.Ask() }'],
    ['an address', 'func H() { get("example.com/x/ask"); ask.Ask() }'],
    ['an import only', 'import _ "example.com/x/ask"\nfunc H() { ask.Ask() }'],
    [
      'a variable of that name',
      'import "example.com/x/ask"\nfunc H() { ask := f(); ask.Ask() }',
    ],
  ])('is not sure about %s', (_, text) => {
    expect(inWeb(text)).toEqual({ sure: [], may: [ASK] });
  });
  it('proves no import without go.mod', () => {
    const { 'go.mod': _, ...files } = {
      ...REPO,
      'web/h.go':
        'package web\nimport "example.com/x/ask"\nfunc H() { ask.Ask() }\n',
    };
    expect(links(files, 'web/h.go')).toEqual({ sure: [], may: [ASK] });
  });
});

/** Per language: the repository, the file that asks, then texts that surely use
 * the first file and texts that may only look like it. */
interface LinkCase {
  repo: Files;
  from: string;
  uses: Record<string, string>;
  not: Record<string, string>;
  /** A second file that declares the same name, and the text that can mean
   * either; the first of `uses` when left out. */
  twin: string;
  either?: string;
}
const LINKS: Record<string, LinkCase> = {
  Java: {
    repo: {
      'src/main/java/app/Ask.java':
        'package app;\n\npublic final class Ask {\n  enum Status { OK }\n  static String ask(String q) { return q; }\n}\n',
    },
    from: 'src/test/java/app/AskTest.java',
    uses: {
      'the same package':
        'package app;\nclass T { void a() { Ask.ask("q"); } }',
      'a new object': 'package app;\nclass T { Object a = new Ask(); }',
      'an import': 'package t;\nimport app.Ask;\nclass T { Ask a; }',
      'a static import':
        'package t;\nimport static app.Ask.ask;\nclass T { String a = ask("q"); }',
      'a whole package': 'package t;\nimport app.*;\nclass T { Ask a; }',
      'the full name': 'package t;\nclass T { app.Ask a; }',
      'Windows line ends':
        'package t;\r\nimport app.Ask;\r\nclass T { Ask a; }',
      'a marked field': 'package app;\nclass T { @Mock Ask a; }',
    },
    not: {
      'an enum member': 'package app;\nenum K { Tell(1), Ask }',
      'a type parameter': 'package app;\nclass T<Ask> { Ask a; }',
      'something else': 'package app;\nclass T { Total a; }',
      'a longer word': 'package app;\nclass T { AskAll a; ReAsk b; }',
      'a comment': 'package app;\n// Ask.ask()\nclass T { /* Ask */ }',
      'a string':
        'package app;\nclass T { String a = "Ask", b = """\nAsk\n"""; }',
      'another package': 'package t;\nclass T { Ask a; }',
      'an import of another one':
        'package app;\nimport vendor.Ask;\nclass T { Ask a; }',
      'a package that starts the same':
        'package t;\nimport app2.*;\nclass T { Ask a; }',
      'its own nested class':
        'package app;\nclass T { static class Ask {} Ask a; }',
      'a method of that name':
        'package app;\nclass T { void Ask() {} void b() { Ask(); } }',
      'a nested name': 'package app;\nclass T { Status a = Status.OK; }',
    },
    twin: 'lib/src/main/java/app/Ask.java',
  },
  Kotlin: {
    repo: {
      'src/main/kotlin/app/Ask.kt':
        'package app\n\nsuspend fun ask(q: String): String = q\n\ndata class Answer(val a: String)\n',
    },
    from: 'src/test/kotlin/app/AskTest.kt',
    uses: {
      'the same package': 'package app\nclass T { fun a() { ask("q") } }',
      'a type': 'package app\nval a = Answer("q")',
      'an import': 'package t\nimport app.ask\nval a = ask("q")',
      'another name for it': 'package t\nimport app.ask as q\nval a = q("q")',
    },
    not: {
      'a method inside `with`':
        'package app\nfun b() { with(client) { ask("q") } }',
      'a method inside `apply`':
        'package app\nval a = Client().apply { ask("q") }',
      'an enum member': 'package app\nenum class K { Tell, Answer }',
      'a type parameter': 'package app\nfun <Answer> b(a: Answer) {}',
      'something else': 'package app\nval a = total(1)',
      'a method': 'package app\nval a = client.ask("q")',
      'its own function':
        'package app\nclass T { fun ask() {} fun b() { ask() } }',
      'a parameter': 'package app\nfun b(ask: () -> Unit) { ask() }',
      'a variable': 'package app\nfun b() { val ask = f(); ask() }',
      'a string': 'package app\nval a = "ask()"',
    },
    twin: 'lib/src/main/kotlin/app/Ask.kt',
  },
  'C#': {
    repo: {
      'src/Ask.cs':
        'using System;\n\nnamespace Shop.Ai\n{\n    public sealed class Ask\n    {\n        public enum Status { Ok }\n    }\n}\n',
    },
    from: 'tests/AskTests.cs',
    uses: {
      'a namespace it uses':
        'using Shop.Ai;\nclass T { void A() { Ask.Go("q"); } }',
      'the same namespace':
        'namespace Shop.Ai;\nclass T { object a = new Ask(); }',
      'a namespace inside it': 'namespace Shop.Ai.Tests;\nclass T { Ask a; }',
      'another name for it': 'using Q = Shop.Ai.Ask;\nclass T { Q a; }',
      'its static members': 'using static Shop.Ai.Ask;\nclass T { }',
      'the full name': 'class T { Shop.Ai.Ask a; }',
      'Windows line ends': 'using Shop.Ai;\r\nclass T { Ask a; }\r\n',
    },
    not: {
      'an enum member': 'using Shop.Ai;\nenum K { Tell = 1, Ask }',
      'something else': 'using Shop.Ai;\nclass T { Total a; }',
      'a longer word': 'using Shop.Ai;\nclass T { AskAll a; ReAsk b; }',
      'a comment': 'using Shop.Ai;\n/* Ask */ class T { } // Ask.Go()',
      'a string':
        'using Shop.Ai;\nclass T { string a = "Ask", b = @"\nAsk\n"; }',
      'no namespace': 'class T { Ask a; }',
      'a namespace that starts the same':
        'using Shop.Aisle;\nclass T { Ask a; }',
      'a method of that name':
        'using Shop.Ai;\nclass T { Task<int> Ask() { return Ask(); } }',
      'a property of that name':
        'using Shop.Ai;\nclass T { public string Ask { get; } }',
      'a nested name': 'using Shop.Ai;\nclass T { Status a; }',
      'its own class':
        'using Shop.Ai;\nnamespace Tests;\nclass T { class Ask { } Ask a; }',
    },
    twin: 'old/Ask.cs',
  },
  PHP: {
    repo: {
      'src/Ask.php':
        '<?php\nnamespace Shop\\Ai;\n\nfinal class Ask\n{\n    public function run(): void {}\n}\n\nfunction ask(string $q): string { return $q; }\n',
    },
    from: 'tests/AskTest.php',
    uses: {
      'an import': '<?php\nuse Shop\\Ai\\Ask;\n(new Ask())->run();',
      'the same namespace': '<?php\nnamespace Shop\\Ai;\n$a = new Ask();',
      'another name for it': '<?php\nuse Shop\\Ai\\Ask as Q;\nQ::run();',
      'a group': '<?php\nuse Shop\\Ai\\{Total, Ask as Q};\nnew Q();',
      'a function': '<?php\nuse function Shop\\Ai\\ask;\necho ask("q");',
      'Windows line ends': '<?php\r\nuse Shop\\Ai\\Ask;\r\nnew Ask();\r\n',
      'the full name': '<?php\n$a = new \\Shop\\Ai\\Ask();',
    },
    not: {
      'an enum member':
        '<?php\nnamespace Shop\\Ai;\nenum K { case Tell; case Ask; }',
      'something else': '<?php\nuse Shop\\Ai\\Total;\nnew Total();',
      'a longer word': '<?php\nnamespace Shop\\Ai;\nnew AskAll(); new ReAsk();',
      'a comment': '<?php\nnamespace Shop\\Ai;\n# Ask\n// ask()\n/* Ask */',
      'a string': '<?php\nnamespace Shop\\Ai;\n$a = "Ask" . \'ask()\';',
      'a text block':
        "<?php\nnamespace Shop\\Ai;\n$a = <<<EOT\n  Ask the user, ask (now)\n  EOT;\n$b = <<<'X'\nAsk\nX;",
      'text around the code':
        '<p>Ask us</p>\n<?php\nnamespace Shop\\Ai;\n?>\n<p>Ask (now)</p>\n<?= 1 ?> Ask',
      'no import': '<?php\nnew Ask();',
      'an import of another one':
        '<?php\nnamespace Shop\\Ai;\nuse Vendor\\Ask;\nnew Ask();',
      'a method':
        '<?php\nnamespace Shop\\Ai;\n$this->ask("q"); $a?->ask(); A::ask();',
      'its own method':
        '<?php\nnamespace Shop\\Ai;\nclass T { function ask() {} }',
      'a variable': '<?php\nnamespace Shop\\Ai;\n$ask("q"); $Ask = 1;',
    },
    twin: 'old/Ask.php',
  },
  Ruby: {
    repo: {
      'lib/shop/ask.rb':
        'require "openai"\n\nmodule Shop\n  class Ask\n    LIMIT = 1\n    def run(q) = q\n  end\nend\n',
    },
    from: 'spec/ask_spec.rb',
    uses: {
      'the full name': 'RSpec.describe Shop::Ask do\nend',
      'a name in the same module':
        'module Shop\n  RSpec.describe Ask do\n  end\nend',
      'a constant in it': 'puts Shop::Ask::LIMIT',
      'Windows line ends': 'describe "a" do\r\n  Shop::Ask.new\r\nend\r\n',
      'a test class of the same module':
        'class Shop::AskTest < Test\n  def test_a = Shop::Ask.new\nend',
    },
    not: {
      'a word list': 'a = %w[Shop::Ask\n Shop::Ask]',
      'other strings': 'a = %q(Shop::Ask) + %(Shop::Ask)',
      'a pattern': 'expect(a).to match(/Shop::Ask/)',
      'something else': 'Shop::Total.new',
      'a longer word': 'Shop::AskAll.new; Shop::ReAsk.new',
      'a comment': '# Shop::Ask.new\n=begin\nShop::Ask\n=end\n',
      'a string': 'a = "Shop::Ask" + \'Shop::Ask\'',
      'a text block': 'a = <<~EOS\n  Shop::Ask the user\nEOS\nb = 1',
      'a text block after `<<` with a constant':
        'all <<TOTAL\na = <<~EOS\n  Shop::Ask the user\nEOS\nb = 1',
      'another module': 'Vendor::Ask.new',
      'no module': 'Ask.new',
      'the module only': 'Shop.configure',
      'its own class': 'module Shop\n  class Ask\n  end\n  Ask.new\nend',
    },
    twin: 'old/ask.rb',
  },
  'Ruby methods': {
    repo: { 'lib/ask.rb': 'def ask(q)\n  q\nend\n' },
    from: 'evals/ask_eval.rb',
    uses: {
      'a file of lib': 'require "ask"\na = ask("q")',
      'a file it loads': 'require_relative "../lib/ask"\nputs(ask("q"))',
    },
    not: {
      'no load': 'a = ask("q")',
      'a load only': 'require_relative "../lib/ask"\n',
      'another file': 'require "vendor/ask"\na = ask("q")',
      'a method': 'require "ask"\na.ask("q")',
      'a longer name': 'require "ask"\nask?("q"); ask_all("q")',
      'a variable': 'require "ask"\nask = f\nask("q")',
    },
    twin: 'spec/ask.rb',
  },
  Elixir: {
    repo: {
      'lib/shop/ask.ex':
        'defmodule Shop.Ask do\n  @moduledoc """\n  defmodule Shop.Old do\n  """\n  def ask(q), do: q\nend\n',
    },
    from: 'test/shop/ask_test.exs',
    uses: {
      'the full name': 'Shop.Ask.ask("q")',
      'an alias': 'alias Shop.Ask\nAsk.ask("q")',
      'another name for it': 'alias Shop.Ask, as: Q\nQ.ask("q")',
      'a group': 'alias Shop.{Total, Ask}\nAsk.ask("q")',
      'an import': 'import Shop.Ask\nask("q")',
      'Windows line ends': 'alias Shop.Ask\r\nAsk.ask("q")\r\n',
      'a test module of the same name':
        'defmodule Shop.AskTest do\n  test "a", do: Shop.Ask.ask("q")\nend',
    },
    not: {
      'a sigil': 'a = ~s(Shop.Ask now)\nb = ~r/Shop.Ask/',
      'something else': 'Shop.Total.of(1)',
      'a longer word': 'Shop.AskAll.go(); Shop.ReAsk.go()',
      'a comment': '# Shop.Ask.ask("q")',
      'a string': 'a = "Shop.Ask"\nb = """\nShop.Ask\n"""',
      'another module': 'Vendor.Ask.ask("q")',
      'no alias': 'Ask.ask("q")',
      'a module inside it': 'Shop.Ask.Total.of(1)',
      'the module around it': 'Shop.start()',
    },
    twin: 'old/ask.ex',
  },
  Rust: {
    repo: {
      'src/ask.rs':
        'pub struct Asker;\n\npub(crate) async fn ask(q: &str) {}\n\nimpl Asker {\n    pub fn run() {}\n}\n',
      'src/lib.rs': 'pub mod ask;\n',
      'Cargo.toml':
        '[package]\nversion = "1"\nname = "my-crate"\n\n[dependencies]\n',
    },
    from: 'tests/it.rs',
    uses: {
      'an import': 'use my_crate::ask::ask;\n#[test]\nfn a() { ask("q"); }',
      'a module': 'use my_crate::ask;\nfn a() { ask::ask("q"); }',
      'a group': 'use my_crate::ask::{ask as q, Asker};\nfn a() { q("q"); }',
      'a whole module': 'use my_crate::ask::*;\nfn a() { ask("q"); }',
      'the full name': 'fn a() { my_crate::ask::ask("q"); }',
      'Windows line ends':
        'use my_crate::ask::Asker;\r\nfn a() { Asker::run(); }',
    },
    not: {
      'a raw string': 'fn a() { b(r##"\nmy_crate::ask::ask()\n"##); }',
      'an enum member': 'use my_crate::ask::*;\nenum K { Tell, Asker }',
      'something else': 'use my_crate::total::total;\nfn a() { total(1); }',
      'a longer word': 'use my_crate::ask::*;\nfn a() { ask_all(); re_ask(); }',
      'a comment': '// my_crate::ask::ask()\n/* my_crate::ask::ask() */',
      'a string': 'fn a() { b("my_crate::ask::ask()"); }',
      'another crate': 'use other::ask::ask;\nfn a() { ask("q"); }',
      'no import': 'fn a() { ask("q"); }',
      'the module only': 'use my_crate::ask;\nfn a() {}',
      'a method': 'use my_crate::ask::*;\nfn a() { c.ask("q"); }',
      'a macro': 'use my_crate::ask::*;\nfn a() { ask!("q"); }',
      'its own function':
        'use my_crate::ask::*;\nfn a() { fn ask() {} ask(); }',
    },
    twin: 'src/ask/mod.rs',
  },
  Swift: {
    repo: {
      'Sources/App/Ask.swift':
        'public struct Asker {\n  enum Status {}\n}\n\n@MainActor public func ask(_ q: String) {}\n',
    },
    from: 'Tests/AppTests/AskTests.swift',
    uses: {
      'an import': '@testable import App\nlet a = Asker()',
      'a function': 'import App\nfunc testA() { ask("q") }',
      'the full name': 'import App\nlet a = App.Asker()',
      'Windows line ends': 'import App\r\nlet a = Asker()\r\n',
    },
    not: {
      'a raw string': 'import App\nlet a = #"say "Asker" now"#',
      'an enum member': 'import App\nenum K { case tell, Asker }',
      'a type parameter': 'import App\nstruct B<Asker> { let a: Asker }',
      'something else': 'import App\nlet a = Total()',
      'a longer word': 'import App\nlet a = AskerAll(ReAsker())',
      'a comment': 'import App\n// Asker()\n/* ask("q") */',
      'a string': 'import App\nlet a = "Asker()"\nlet b = """\nAsker\n"""',
      'no import': 'import Other\nlet a = Asker()',
      'a method': 'import App\nlet a = c.ask("q")',
      'its own function':
        'import App\nclass T { func ask() {}; func b() { ask() } }',
      'a label': 'import App\nf(ask: 1)',
      'a nested name': 'import App\nlet a: Status',
    },
    twin: 'Sources/App/Old.swift',
  },
  Dart: {
    repo: {
      'lib/ask.dart':
        'abstract class Asker {\n  void run();\n}\n\nFuture<Map<String, int>> ask(String q) async => {};\n',
      'pubspec.yaml': 'name: shop\nversion: 1.0.0\n',
    },
    from: 'test/ask_test.dart',
    uses: {
      'an import': "import 'package:shop/ask.dart';\nvoid main() { ask('q'); }",
      'a path': "import '../lib/ask.dart';\nvoid main() { ask('q'); }",
      'a type': "import 'package:shop/ask.dart';\nclass F extends Asker {}",
      'a prefix': "import 'package:shop/ask.dart' as s;\nfinal a = s.ask('q');",
      'one name':
        "import 'package:shop/ask.dart' show ask;\nfinal a = ask('q');",
      'Windows line ends':
        "import 'package:shop/ask.dart';\r\nvoid main() { ask('q'); }\r\n",
    },
    not: {
      'an enum member':
        "import 'package:shop/ask.dart';\nenum K { tell, Asker }",
      'something else': "import 'package:shop/ask.dart';\nfinal a = total(1);",
      'a longer word':
        "import 'package:shop/ask.dart';\nfinal a = askAll(reask('q'));",
      'a comment': "import 'package:shop/ask.dart';\n// ask('q')\n/* Asker */",
      'a string': "import 'package:shop/ask.dart';\nfinal a = 'ask()';",
      'another package':
        "import 'package:other/ask.dart';\nfinal a = ask('q');",
      'no import': "final a = ask('q');",
      'a hidden name':
        "import 'package:shop/ask.dart' hide ask;\nfinal a = ask('q');",
      'a name behind a prefix':
        "import 'package:shop/ask.dart' as s;\nfinal a = ask('q');",
      'a method': "import 'package:shop/ask.dart';\nfinal a = c.ask('q');",
      'its own method':
        "import 'package:shop/ask.dart';\nclass T { int ask(int q) => 1; void b() { ask(1); } }",
    },
    twin: 'old/ask.dart',
    either:
      "import '../lib/ask.dart';\nimport '../old/ask.dart';\nfinal a = ask('q');",
  },
};
describe.each(Object.entries(LINKS))('linksOf: %s', (_, c) => {
  const [file] = Object.keys(c.repo);
  const from = (text: string) => links({ ...c.repo, [c.from]: text }, c.from);
  it.each(Object.entries(c.uses))('follows %s', (_, text) => {
    expect(from(text).sure).toEqual([file]);
  });
  it.each(Object.entries(c.not))('is not sure about %s', (_, text) => {
    expect(from(text).sure).toEqual([]);
  });
  it('is not sure when two files declare the name', () => {
    const files = { ...c.repo, [c.twin]: c.repo[file] };
    const text = c.either ?? Object.values(c.uses)[0];
    expect(links({ ...files, [c.from]: text }, c.from)).toEqual({
      sure: [],
      may: [file, c.twin].sort(),
    });
  });
});

describe('a Kotlin file for Java', () => {
  it.each([
    ['app/ask.kt', 'fun ask() = 1\n', 'ask AskKt'],
    ['app/my-ask.kt', 'suspend fun ask() = 1\n', 'ask My_askKt'],
    ['app/order--ask.kt', 'fun ask() = 1\n', 'ask Order__askKt'],
    ['app/2fa.kt', '@Old("x") inline fun <T> T.ask() = 1\n', 'ask _2faKt'],
    ['app/Ask.kt', 'class Ask\n\ninternal fun ask() = 1\n', 'Ask ask AskKt'],
    // Nothing here that Java could call on the class of the file.
    ['app/Ask.kt', 'class Ask {\n    fun ask() = 1\n}\n', 'Ask'],
    ['app/Ask.kt', 'private fun ask() = 1\n', 'ask'],
    ['app/Ask.kt', 'private inline fun ask() = 1\n', 'ask'],
    ['app/Ask.kt', 'fun interface Ask {\n    fun ask(): Int\n}\n', 'Ask'],
    ['app/Ask.kt', '// fun ask() = 1\nclass Ask\n', 'Ask'],
    ['app/Ask.scala', 'def ask() = 1\n', 'ask'],
  ])('%s with %j declares %s', (file, text, names) => {
    expect(read({ [file]: `package app\n\n${text}` }, file)).toEqual([
      'app',
      names.split(' '),
    ]);
  });

  it('is used by a Java test that calls its function', () => {
    const FILE = 'src/main/kotlin/app/Ask.kt';
    const TEST = 'src/test/java/app/AskTest.java';
    const usesOf = (body: string) =>
      links(
        {
          [FILE]: 'package app\n\nfun ask(q: String) = q\n',
          [TEST]: `package app;\nclass AskTest { String a = ${body}; }\n`,
        },
        TEST
      ).sure;
    expect(usesOf('AskKt.ask("q")')).toEqual([FILE]);
    expect(usesOf('"AskKt.ask()"')).toEqual([]);
    expect(usesOf('client.AskKt.ask("q")')).toEqual([]);
  });
});

describe('holdsTests', () => {
  const holds = (text: string, file = 'src/a.rs') =>
    holdsTests(units({ [file]: text })[0]);
  it.each(['#[test]', '#[tokio::test]', '#[ test ]', '#[rstest]'])(
    'finds %s',
    (mark) => {
      expect(holds(`${mark}\nfn a() {}`)).toBe(true);
    }
  );
  it('takes no comment, no string and no other language', () => {
    expect(holds('// #[test]\nfn a() { b("#[test]") }')).toBe(false);
    expect(holds('#[cfg(test)]\nmod tests;\n#[tested]\nfn a() {}')).toBe(false);
    expect(holds('var a = 1 #[test]', 'a.swift')).toBe(false);
  });
});

describe('mentions', () => {
  const says = (text: string, file = 'ask/ask.go') => {
    const [from, to] = units({
      'a/a_test.go': text,
      [file]: 'package ask\nfunc AskOnce() {}\nfunc ask_all() {}\n',
    });
    return mentions(from, to);
  };
  it('counts strings and parts of a name, not comments or longer words', () => {
    expect(says('var a = "run ./ask"')).toBe(true);
    expect(says('func TestX() { askonce() }')).toBe(true);
    expect(says('func test_ask_all() {}')).toBe(true);
    expect(says('// ask\nvar a = "task asked"')).toBe(false);
  });
  it('takes a file name with signs in it', () => {
    expect(says('var a = "c++(1"', 'ask/c++(1.go')).toBe(true);
    expect(says('var a = 2', 'ask/+.go')).toBe(false);
  });
});

/** Text that makes a careless pattern start again at every line. */
const HOSTILE: [string, string[]][] = [
  [
    'a.go',
    [
      'interface{',
      'interface{}',
      'a.',
      'Ab ',
      '"',
      'import "a"\n',
      '\n',
      ' ',
      'a',
      'a,',
      'const (\n',
      'func A\n',
      'package a\n',
    ],
  ],
  [
    'a.java',
    [
      '\n',
      ' ',
      'public\n',
      'public ',
      '@A(',
      'import a\n',
      'import a.',
      'package a\n',
      'class A\n',
      'fun <',
      'a<',
    ],
  ],
  [
    'a.cs',
    [
      '\n',
      'using a.',
      'using a;\n',
      'using a = ',
      'namespace a\n',
      'namespace a.',
    ],
  ],
  [
    'a.php',
    [
      '\n',
      '<?php ?>',
      '?>',
      '<?php\n<<<A\n',
      '<?php\nuse a\\{\n',
      '<?php\nuse a\\b;\n',
      'use a\\',
    ],
  ],
  [
    'a.rb',
    [
      '\n',
      'class A\n',
      'class A::',
      '<<~A\n',
      'require "a"\n',
      'def a\n',
      'A::',
    ],
  ],
  [
    'a.ex',
    [
      '\n',
      'defmodule A do\n',
      'defmodule A.',
      'alias A.{\n',
      'alias A, as: ',
      'A.',
    ],
  ],
  ['a.rs', ['\n', 'use a::{', 'use a;\n', 'pub(', 'fn a\n', 'use a::b as ']],
  ['a.swift', ['\n', 'import a\n', '@a ', 'func a\n', '#']],
  ['a.dart', ['\n', 'a ', 'a\n', 'a<', 'import "a";\n', 'class A\n']],
  ['b.rb', ['%w[', '%(', '(/']],
  ['b.ex', ['~s(', '~r/']],
  ['b.rs', ['#', 'r##"', '#"', 'enum A ', 'enum A {']],
  ['b.kt', ['class A<', 'fun <A, ', 'enum class A {']],
  ['c.kt', ['a ', '@a(b) ', 'private ', 'fun ', 'fun\t\t']],
];
describe.each(HOSTILE)('a hostile 1 MB %s', (file, parts) => {
  it.each(parts)('%j ends soon', (part) => {
    const text = part.repeat(1_000_000 / part.length);
    expect(timeOf(() => links({ [file]: text }, file))).toBeLessThan(8_000);
  });
});
it('the words of a test are read once, however many calls ask for them', () => {
  const [test, call] = units({
    'a_test.go': `package a\n${'func TestAsk(t *testing.T) { total(1) }\n'.repeat(25_000)}`,
    'summary.go': 'package b\nfunc Summary() {}\n',
  });
  const askOften = () => {
    for (let i = 0; i < 400; i++) expect(mentions(test, call)).toBe(false);
  };
  expect(timeOf(askOften)).toBeLessThan(8_000);
});
it.each(['a.rs', 'a.swift'])('a string of # in %s is read once', (file) => {
  const text = `let s = "${'#'.repeat(200_000)} end";\n`;
  expect(timeOf(() => links({ [file]: text }, file))).toBeLessThan(8_000);
});
