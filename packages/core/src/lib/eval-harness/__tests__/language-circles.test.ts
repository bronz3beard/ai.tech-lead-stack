/** Code that refers to itself: every walk over functions, constants and types
 * has to end, and none may take the tick from an ordinary test. */
import { CASES } from './fixtures/language-cases';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

/** Per language: what stands behind the test and behind the eval. */
const CIRCLES: Record<string, string> = {
  Go: 'const K = K\nvar A, B = B(A), A(B)\ntype T struct{ T }\ntype U V\ntype V U\nfunc again(q string) string { return again(q) }\nfunc a(q string) string { return b(q) }\nfunc b(q string) string { return a(b(q)) }\nfunc (t T) Run(t T) { t.Run(t) }\n',
  Java: 'class T extends T { static final T K = K; T t = new T(t); static String a(String q) { return b(q); } static String b(String q) { return a(b(q)); } }\n@U @interface U { }\ninterface V extends W { }\ninterface W extends V { }\n',
  Kotlin:
    'const val K = K\nval a by lazy { a }\nopen class T(val t: T) : T(t)\ntypealias U = V\ntypealias V = U\nfun a(q: String): String = b(q)\nfun b(q: String): String = a(b(q))\n',
  'C#': 'class T : T { const string K = K; T t = new(new T(t)); static string A(string q) => B(q); static string B(string q) => A(B(q)); }\nclass DemoAttribute : LiveAttribute { }\nclass LiveAttribute : DemoAttribute { }\n',
  Ruby: 'K = K\nL = [L, K]\nclass T < T\n  include T\n  def a(q) = b(q)\n  def b(q)\n    a(b(q))\n  end\n  define_method(:c) { |c| c.c(c) }\nend\n',
  PHP: 'class T extends T { const K = self::K; use T; public T $t; function a($q) { return $this->b($q); } function b($q) { return $this->a($this->b($q)); } }\n',
  Rust: 'const K: &str = K;\nstruct T { t: Box<T> }\ntype U = V;\ntype V = U;\nimpl T for T { fn t(&self, t: T) { t.t(t) } }\nfn a(q: &str) -> String { b(q) }\nfn b(q: &str) -> String { a(&b(q)) }\nmacro_rules! m { () => { m!() } }\n',
  Swift:
    'let k = k\nclass T: T { let t: T = T(t) }\ntypealias U = V\ntypealias V = U\nextension T: T { }\nfunc a(_ q: String) -> String { b(q) }\nfunc b(_ q: String) -> String { a(b(q)) }\n',
  Dart: 'const k = k;\nclass T extends T { T t = T(t); }\ntypedef U = V;\ntypedef V = U;\nString a(String q) => b(q);\nString b(String q) => a(b(q));\n',
  Elixir:
    'defmodule T do\n  use T\n  alias T.T\n  @k @k\n  def a(q), do: b(q)\n  def b(q), do: q |> b() |> a()\n  defmacro m(q), do: m(q)\nend\n',
};
it.each(Object.entries(CIRCLES))('%s', (name, circles) => {
  const { file, code, project, test, eval: own } = CASES[name];
  const files = {
    ...project,
    [file]: code + circles,
    [test[0]]: test[1] + circles,
    [own[0]]: own[1] + circles,
  };
  let got: Record<string, string> = {};
  const judge = () => {
    got = verdictsOf({ files, file });
  };
  expect(timeOf(judge)).toBeLessThan(2_000);
  expect(got).toMatchObject({
    'CL-TEST': `present ${test[0]}`,
    'CL-EVAL': `present ${own[0]}`,
  });
});
