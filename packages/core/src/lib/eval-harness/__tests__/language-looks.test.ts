/** Evals that only look whether there is an answer: Scala, whose statements are
 * not read, and long texts. The others stand in `language-shown.test.ts`. */
import { unitsOf } from '../language-links';
import { doneIn } from '../language-shown';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

const ASKER = 'src/main/scala/shop/Asker.scala';
const EVAL = 'src/test/scala/shop/evals/AskerEvalSuite.scala';
/** What is said of a suite that does this with its answer. */
const saidOf = (does: string) =>
  verdictsOf({
    files: {
      'build.sbt': 'name := "shop"\n',
      [ASKER]:
        'package shop\n\nimport com.openai.client.OpenAIClient\n\nclass Asker(client: OpenAIClient) {\n  def ask(question: String): String =\n    client.responses().create(params(question)).outputText\n}\n',
      [EVAL]: `package shop.evals\n\nimport org.scalatest.funsuite.AnyFunSuite\nimport shop.Asker\n\nclass AskerEvalSuite extends AnyFunSuite {\n  test("answers") {\n    val answer = new Asker(client).ask("What is the capital of France?")\n    ${does}\n  }\n}\n`,
    },
    file: ASKER,
  })['CL-EVAL'];

describe('an eval in Scala', () => {
  it.each([
    'assert(answer.nonEmpty)',
    'assert(answer != null && answer.trim.nonEmpty, s"got $answer")',
    'assert(answer != "")',
    'assert(Option(answer).isDefined)',
    'assert(answer.length > 0)',
    'assertNotEquals(answer, "")',
    'answer should not be empty',
    'answer should not be null',
    'answer.length should be > 0',
    'if (answer.isEmpty) sys.exit(1)',
    'answers.foreach(a => assert(a.nonEmpty))',
    'assert(answers.forall(_.nonEmpty))',
    'assert(answers.count(_.isEmpty) == 0)',
    'all(answers) should not be empty',
    'val ok = answer.nonEmpty\n    assert(ok)',
    'val ok: Boolean = !answer.isEmpty\n    assert(ok, "no answer")',
    'val ok = answers.forall(_.nonEmpty)\n    ok shouldBe true',
  ])('is not confirmed when any answer will do: %s', (does) => {
    expect(saidOf(does)).toBe(
      `unknown ${EVAL}: it only looks whether there is an answer`
    );
  });
  it.each([
    'assert(answer == "Paris")',
    'assert(answer.nonEmpty && answer.contains("Paris"))',
    'assert(answer.nonEmpty); assert(answer == "Paris")',
    'answer should not be empty\n    answer should include("Paris")',
    'assert(answer.length < 280)',
    'assert(answer.isRefund)',
    'answer should be (Label.NONE)',
    'assert(answers.forall(_.contains("Paris")))',
    'assert(grade(answer) > 3)',
    'val ok = answer.nonEmpty && answer.contains("Paris")\n    assert(ok)',
    'val ok = answer.nonEmpty\n    assert(ok)\n    assert(answer == "Paris")',
    'val ok = answer.nonEmpty\n    val right = matches(answer)\n    assert(ok && right)',
  ])('is confirmed when it says more of it: %s', (does) => {
    expect(saidOf(does)).toBe(`present ${EVAL}`);
  });
  it.each([
    'println(answer)',
    'println(answer)\n  }\n  it should "say more" in {\n    println(answer)',
  ])('is not confirmed when it only shows it: %s', (does) => {
    expect(saidOf(does)).toBe(
      `unknown ${EVAL}: it only shows or keeps its answers`
    );
  });
});

/** The largest eval that is read, with the longest statements. */
it.each([
  ['e.go', 'if x == "" { n++ }\n'],
  ['e.go', 'okN := x != ""\n'],
  ['e.go', 'if xN == "" { xN = x }\n'],
  ['e.go', 'if n < x.a.length || '],
  ['e.go', 'switch {\ncase x == "":\nn++\n'],
  ['e.go', 'struct {\nx string\n}\n'],
  ['e.kt', 'x.aB'],
  ['e.kt', 'x ?: error("a") ?: '],
  ['e.kt', '(x ?: "").'],
  ['e.kt', 'x.filter { it }.'],
  ['e.rb', 'x.to_s.'],
  ['e.rb', 'expect(x).not_to '],
  ['e.rb', 'raise "a" unless x\n'],
  ['e.rb', 'let(:x) { x }\n'],
  ['e.rs', 'x.unwrap().'],
  ['e.exs', 'for {x, y} <- x, do: '],
  ['e.cs', 'Assert.All(x, x => Assert.NotNull(x));\n'],
  ['e.dart', 'x.forEach((x) { x; });\n'],
  ['e.php', 'foreach ($x as [$x, $x]) { $x; }\n'],
  ['e.java', 'x.stream().filter(X::x).'],
  ['e.scala', 'x.forall('],
  ['e.scala', 'it should '],
  ['e.scala', 'assert(x.nonEmpty)\n'],
  ['e.scala', '!x && '],
  ['e.scala', 'x = '],
  ['e.go', 'err = json.Unmarshal([]byte(x), &v)\n'],
  ['e.go', '"\\S\\S'],
  ['e.go', '\nx = x.some '],
  ['e.java', 'try { '],
  ['e.java', 'try { mapper.readTree(x); '],
  ['e.kt', 'x.filter { it != "" }.size * 2 / x.size\n'],
  ['e.kt', 'x.size / '],
  ['e.kt', 'chan.send(x)\n'],
  ['e.kt', 'x { '],
  ['e.rb', 'x =~ /.+.+.+/\n'],
  ['e.rb', 'begin\n JSON.parse(x)\nrescue JSON::ParserError\n n\nend\n'],
  ['e.rb', 'case x\nwhen "" then 1\n'],
  ['e.rs', 'let Ok(v) = serde_json::from_str(&x) else { panic!() };\n'],
  ['e.php', 'match($x) { '],
  ['e.php', 'json_decode($x); json_last_error();\n'],
  ['e.cs', 'x switch { '],
  ['e.dart', '(a, b) {} '],
  ['e.swift', 'group.addTask { x }\n'],
  ['e.swift', 'x.forEach { $0.got = x }\n'],
  ['e.java', 'x.setX(x);\n'],
  ['e.java', 'x.forEach(xN -> xN.y = x);\n'],
  ['e.dart', 'x = [for (final x in x) if (x == "") x];\n'],
  ['e.exs', 'for x <- x, x = x, x == "", do: x\n'],
  ['e.exs', 'with x when x <- x, '],
])('stays fast on a hostile eval that looks: %s, %j', (file, part) => {
  let n = 0;
  const line = `${part.repeat(4_800 / part.length)}\n`;
  const text = `x := ask(1)\n${line.repeat(41)}`.replace(
    /(?<=x|ok)N/g,
    () => `${n++ % 3_000 || ''}`
  );
  const units = unitsOf([{ file, text }]);
  const asked = [{ file, at: text.indexOf('ask'), name: 'ask' }];
  expect(timeOf(() => doneIn({ units, asked }))).toBeLessThan(6_000);
});
