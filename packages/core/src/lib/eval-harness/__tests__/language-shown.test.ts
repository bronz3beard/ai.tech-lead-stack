import { unitsOf } from '../language-links';
import { onlyShows } from '../language-shown';
import { CASES } from './fixtures/language-cases';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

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
      expect(judge(asks)).toBe(`unknown ${c.eval[0]}`);
    });
    it('is not confirmed when it prints the answer', () => {
      const does = prints.replace('…', () => asks.replace('_ = ', ''));
      expect(judge(does)).toBe(`unknown ${c.eval[0]}`);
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
      expect(judge(shows)).toBe(`unknown ${c.eval[0]}`);
    });
  }
);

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
  ['e.go', 'for _, x := range x {\n'],
  ['e.kt', 'x.map { x -> x }\n'],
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
  expect(timeOf(() => onlyShows({ units, asked }))).toBeLessThan(8_000);
});
it('stays fast on an answer that goes through thousands of names', () => {
  const steps = Array.from({ length: 8_000 }, (_, i) => `x${i + 1} := x${i}\n`);
  const text = `x0 := ask(1)\n${steps.join('')}fmt.Println(x8000)\n`;
  const units = unitsOf([{ file: 'e.go', text }]);
  const asked = [{ file: 'e.go', at: text.indexOf('ask'), name: 'ask' }];
  const shows = () => expect(onlyShows({ units, asked })).toBe(true);
  expect(timeOf(shows)).toBeLessThan(8_000);
});
