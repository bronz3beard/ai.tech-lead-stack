import { linksOf, unitsOf } from '../language-links';
import { whatIsHanded } from '../language-stand-ins';
import { timeOf } from './fixtures/time-of';

const FILES = {
  ruby: ['lib/a.rb', 'class Asker\n  def ask(q)\n  end\nend\n', 'evals/e.rb'],
  kotlin: ['src/a.kt', 'package a\nclass Asker\n', 'src/evals/e.kt'],
};
const START = {
  ruby: 'require_relative "../lib/a"\n',
  kotlin: 'package a.evals\nimport a.Asker\n',
};

/** Per language: its product, the eval with `…` for the code, functions that
 * give a written answer, and what only looks like one. */
const HANDS: Record<
  string,
  {
    product: [string, string];
    eval_: [string, string];
    own: string[];
    records: string[];
  }
> = {
  go: {
    product: [
      'a/a.go',
      'package a\nfunc Ask(m Message) string {\n}\ntype Message struct {\n}\n',
    ],
    eval_: [
      'a/a_eval_test.go',
      'package a\nfunc TestA(t *testing.T) {\n\t…\n}\n',
    ],
    own: ['Ask(func(q string) string { return "Paris" })'],
    records: [
      'Ask(Message{Role: "user", Text: q})',
      'Ask(func(s string) { fmt.Println("got", s) })',
    ],
  },
  rust: {
    product: [
      'src/a.rs',
      'pub fn ask(m: Message) -> String {\n}\npub struct Message {\n}\n',
    ],
    eval_: ['evals/e.rs', 'use my_crate::a;\nfn main() {\n    …\n}\n'],
    own: ['a::ask(|q| "Paris".to_string());'],
    records: [
      'a::ask(Message { role: "user", text: q });',
      'a::ask(|s| println!("got {s}"));',
    ],
  },
  ruby: {
    product: ['lib/a.rb', 'class Asker\n  def ask(q)\n  end\nend\n'],
    eval_: ['evals/e.rb', 'require_relative "../lib/a"\n…\n'],
    own: [
      'Asker.new(->(q) { "Paris" }).ask(q)',
      'Asker.new(proc { "Paris" }).ask(q)',
    ],
    records: [
      'Asker.new.ask({ role: "user", content: q })',
      'Asker.new(->(s) { puts "got #{s}" }).ask(q)',
      'Asker.new.ask({ "role" => "user", "content" => q })',
    ],
  },
  dart: {
    product: ['lib/a.dart', 'class Asker {\n  ask(q) {}\n}\n'],
    eval_: [
      'evals/e.dart',
      "import '../lib/a.dart';\nvoid main() async {\n  …\n}\n",
    ],
    own: [
      "Asker((q) => 'Paris').ask(q);",
      "Asker((q) async {\n    return 'Paris';\n  }).ask(q);",
    ],
    records: [
      "Asker().ask({'role': 'user', 'content': q});",
      "Asker((s) => print('got $s')).ask(q);",
    ],
  },
  kotlin: {
    product: ['src/a.kt', 'package a\nclass Asker\n'],
    eval_: [
      'src/evals/e.kt',
      'package a.evals\nimport a.Asker\nfun main() {\n  …\n}\n',
    ],
    own: [
      'Asker({ "Paris" }).ask(q)',
      'Asker({ q -> "Paris" }).ask(q)',
      'Asker(send = { "Paris" }).ask(q)',
    ],
    records: [
      'Asker().ask(mapOf("role" to "user", "content" to q))',
      'Asker({ s -> println("got $s") }).ask(q)',
    ],
  },
  swift: {
    product: ['Sources/App/A.swift', 'public struct Asker {\n}\n'],
    eval_: ['Tests/Evals/E.swift', 'import App\nfunc run() {\n  …\n}\n'],
    own: ['Asker(send: { _ in "Paris" }).ask(q)'],
    records: [
      'Asker().ask(["role": "user", "content": q])',
      'Asker(log: { print("got", $0) }).ask(q)',
    ],
  },
};
describe.each(Object.entries(HANDS))(
  'what an eval hands over: %s',
  (_, { product, eval_, own, records }) => {
    const handed = (does: string) => {
      const [file, around] = eval_;
      const units = unitsOf([
        { file: 'Cargo.toml', text: '[package]\nname = "my_crate"\n' },
        { file: product[0], text: product[1] },
        { file, text: around.replace('…', () => does) },
      ]);
      const { through } = linksOf(units);
      const isBeside = (f: string) => f === file;
      const beside = units.filter((u) => isBeside(u.file));
      return whatIsHanded({ units: beside, through, isBeside });
    };
    it.each(own)('is a function with a written answer: %s', (does) => {
      expect(handed(does)).toBe('its own');
    });
    it('is not known in an eval with thousands of uses', () => {
      const does = `${records[0]}\n`.repeat(3_001);
      expect(handed(does)).toBe('its own');
    });
    it.each(records)('is a record or only shows something: %s', (does) => {
      expect(handed(does)).not.toBe('its own');
    });
  }
);

/** What an eval hands over is told by the projects in `whole-projects`. */
const timeFor = (language: keyof typeof FILES, part: string, times: number) => {
  const [home, code, file] = FILES[language];
  let n = 0;
  const text = part
    .repeat(times)
    .replace(/(?<=[ab])N/g, () => `${n++ % 5_000}`)
    .padEnd(1_000_000, 'x = 1\n');
  const units = unitsOf([
    { file: home, text: code },
    { file, text: START[language] + text },
  ]);
  const { through } = linksOf(units);
  const isBeside = (f: string) => f.includes('evals/');
  const own = units.filter((u) => isBeside(u.file));
  return timeOf(() => whatIsHanded({ units: own, through, isBeside }));
};
it.each<[keyof typeof FILES, string]>([
  ['ruby', 'Asker.new('],
  ['ruby', 'aN = Asker.new(aN)\n'],
  ['ruby', 'x = Asker.ask x,\n'],
  ['ruby', 'def aN(aN)\n'],
  ['kotlin', 'Asker('],
  ['kotlin', 'val aN = Asker(bN)\n'],
  ['kotlin', 'fun aN(bN: B) = Asker(aN(bN))\n'],
  ['kotlin', 'x a(b '],
])('stays fast on a hostile 1 MB eval in %s: %j', (language, part) => {
  const time = timeFor(language, part, 1_000_000 / part.length);
  expect(time).toBeLessThan(8_000);
});
it.each([
  ['calls', 'val aN = 1\nval bN = 1\nAsker(aN, bN)\n', 2_500],
  ['calls with a part', 'val aN = 1\nAsker(aN.b)\n', 2_500],
  [
    'a function that calls itself',
    'fun f(a: B) {\n  Asker(a)\n  f(a)\n}\n',
    2_500,
  ],
  [
    'one list',
    `${'val aN = 1\n'.repeat(300)}Asker([${'aN, '.repeat(300)}])\n`,
    7,
  ],
])('stays fast on a 1 MB eval with thousands of names: %s', (_, ...part) => {
  expect(timeFor('kotlin', ...part)).toBeLessThan(4_000);
});
