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
 * give a written answer, and records with a written part. */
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
    records: ['Ask(Message{Role: "user", Text: q})'],
  },
  rust: {
    product: [
      'src/a.rs',
      'pub fn ask(m: Message) -> String {\n}\npub struct Message {\n}\n',
    ],
    eval_: ['evals/e.rs', 'use my_crate::a;\nfn main() {\n    …\n}\n'],
    own: ['a::ask(|q| "Paris".to_string());'],
    records: ['a::ask(Message { role: "user", text: q });'],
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
    records: ["Asker().ask({'role': 'user', 'content': q});"],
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
    records: ['Asker().ask(mapOf("role" to "user", "content" to q))'],
  },
  swift: {
    product: ['Sources/App/A.swift', 'public struct Asker {\n}\n'],
    eval_: ['Tests/Evals/E.swift', 'import App\nfunc run() {\n  …\n}\n'],
    own: ['Asker(send: { _ in "Paris" }).ask(q)'],
    records: ['Asker().ask(["role": "user", "content": q])'],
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
    it.each(records)('is a record with a written part: %s', (does) => {
      expect(handed(does)).not.toBe('its own');
    });
  }
);

/** What an eval hands over is told by the projects in `whole-projects`. */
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
  const [home, code, file] = FILES[language];
  let n = 0;
  const text =
    START[language] +
    part
      .repeat(1_000_000 / part.length)
      .replace(/(?<=[ab])N/g, () => `${n++ % 5_000}`);
  const units = unitsOf([
    { file: home, text: code },
    { file, text },
  ]);
  const { through } = linksOf(units);
  const isBeside = (f: string) => f.includes('evals/');
  const own = units.filter((u) => isBeside(u.file));
  const time = timeOf(() => whatIsHanded({ units: own, through, isBeside }));
  expect(time).toBeLessThan(8_000);
});
