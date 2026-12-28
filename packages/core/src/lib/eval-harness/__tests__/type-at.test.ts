import { fullNameOf, typeAt } from '../kits/type-at';
import { lex } from '../lex';

/** The type around the line that has `HERE` in it. */
function around(file: string, text: string) {
  const line = text.split('\n').findIndex((l) => l.includes('HERE')) + 1;
  const type = typeAt({ file, lexed: lex({ file, text }), line });
  return type && fullNameOf(type);
}

it.each([
  // Braces between the name of a type and its own brace.
  ['a.kt', 'class Ask(val log: () -> Unit = { }) {\n  HERE()\n}', 'Ask'],
  [
    'A.java',
    'record Ask(@Size({1, 2}) String a, @B({ }) int b) {\n  HERE();\n}',
    'Ask',
  ],
  [
    'a.cs',
    'class Ask(Func<int> f) : Base(new() { A = 1 }) {\n  HERE();\n}',
    'Ask',
  ],
  // A class without a name keeps the one around it.
  ['a.kt', 'class Ask {\n  val a = object : Tool {\n    HERE()\n  }\n}', 'Ask'],
  [
    'A.java',
    'class Ask {\n  void a() { run(new Tool() {\n    void b() { HERE(); }\n  }); }\n}',
    'Ask',
  ],
  // What has ended is not around the line.
  ['A.java', 'class A {\n  class B { }\n  HERE();\n}', 'A'],
  ['A.java', 'class A { }\nHERE();\n', null],
  // Names that look like a type.
  ['a.kt', 'class Ask {\n  val a = Foo::class to { HERE() }\n}', 'Ask'],
  [
    'A.java',
    'class Ask {\n  Class<?> a = Foo.class; void b() { HERE(); }\n}',
    'Ask',
  ],
  ['a.kt', 'fun ask() {\n  "class A {"\n  // class B {\n  HERE()\n}', null],
])('in %s, %j: %s', (file, text, name) => {
  expect(around(file, text)).toBe(name);
});
