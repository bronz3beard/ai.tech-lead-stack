import { unitsOf } from '../language-links';
import { nearOf, outerNamesOf } from '../language-near';
import { timeOf } from './fixtures/time-of';
import { verdictsOf } from './fixtures/verdicts-of';

const namesIn = (file: string, text: string) => [
  ...outerNamesOf(unitsOf([{ file, text }])[0]),
];

describe('the names that other files can use', () => {
  it.each([
    [
      'a_test.go',
      'package a\n\nvar canned = &Canned{}\n\nvar (\n\tcases = []Case{}\n)\n\ntype Canned struct{}\n\nfunc (c *Canned) Ask(q string) string { return "a" }\n\nfunc TestA(t *testing.T) {\n\tclient := New()\n\tvar own = 1\n}\n',
      ['canned', 'cases', 'Canned', 'Ask', 'TestA'],
    ],
    [
      'Base.java',
      'class Base {\n  protected Client client = new Canned();\n  Client made() {\n    Client own = new Canned();\n    this.kept = own;\n    return own;\n  }\n}\n',
      ['Base', 'client', 'made', 'kept'],
    ],
    [
      'Base.kt',
      'open class Base {\n  val client by lazy { Canned() }\n  val cases = listOf("a")\n  fun made(): Client {\n    val own = Canned()\n    return own\n  }\n}\n',
      ['Base', 'client', 'cases', 'made'],
    ],
    [
      'Base.cs',
      'public class Base\n{\n  protected readonly Canned _client = new();\n  public void Made()\n  {\n    var own = 1;\n  }\n}\n',
      ['Base', '_client', 'Made'],
    ],
    [
      'spec/support/client.rb',
      'CASES = ["a"]\nRSpec.shared_context "client" do\n  let(:client) { Canned.new }\n  before do\n    own = 1\n  end\n  def made\n    other = 2\n  end\nend\n',
      ['CASES', 'client', 'made'],
    ],
    [
      'Base.php',
      '<?php\nabstract class Base\n{\n  protected $client = null;\n  protected function made()\n  {\n    $own = 1;\n    $this->kept = $own;\n  }\n}\n',
      ['Base', 'client', 'made', 'kept'],
    ],
    [
      'base.dart',
      'final client = Canned();\nvoid main() {\n  final own = 1;\n}\n',
      ['client', 'main'],
    ],
  ])('%s', (file, text, names) => {
    expect(namesIn(file, text).sort()).toEqual([...names].sort());
  });
});

it('takes the files that are used, also by one of them, and no other', () => {
  const units = unitsOf([
    {
      file: 'a/eval_test.go',
      text: 'package a\n\nfunc TestEval(t *testing.T) { client := fresh(); ask(client) }\n',
    },
    {
      file: 'a/fresh_test.go',
      text: 'package a\n\nfunc fresh() Client { return stored }\n',
    },
    { file: 'a/stored_test.go', text: 'package a\n\nvar stored = &Canned{}\n' },
    {
      file: 'a/other_test.go',
      text: 'package a\n\nfunc TestOther(t *testing.T) { client := &Memory{} }\n',
    },
  ]);
  const near = nearOf({ unit: units[0], used: [], beside: units });
  expect(near.map((u) => u.file)).toEqual([
    'a/eval_test.go',
    'a/fresh_test.go',
    'a/stored_test.go',
  ]);
});

const ASK =
  'package ask\n\nimport "github.com/openai/openai-go"\n\nfunc Ask(c openai.Client, q string) string {\n\treturn c.Responses.New(ctx, openai.Params{Input: q}).OutputText()\n}\n';
/** Other tests of the same Go package. */
const others = (count: number, body: string) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `ask/a${i}_test.go`,
      `package ask\n\nimport "testing"\n\n${Array.from({ length: 40 }, (_, k) => `func TestA${i}x${k}(t *testing.T) {\n${body.replace(/N/g, String(k))}}\n`).join('\n')}`,
    ])
  );
it('confirms a small eval in a large Go package', () => {
  const files = {
    'go.mod': 'module example.com/x\n',
    'ask/ask.go': ASK,
    'ask/ask_eval_test.go':
      'package ask\n\nimport "testing"\n\nfunc TestAskEval(t *testing.T) {\n\tif got := Ask(real, "Capital of France?"); got != "Paris" {\n\t\tt.Fatal(got)\n\t}\n}\n',
    ...others(
      25,
      '\tgot := Parse("a line with number N")\n\tif got != N {\n\t\tt.Errorf("Parse gave %d, want %d and nothing else than that number", got, N)\n\t}\n'.repeat(
        3
      )
    ),
  };
  expect(verdictsOf({ files, file: 'ask/ask.go' })['CL-EVAL']).toBe(
    'present ask/ask_eval_test.go'
  );
});
it('stays fast on a large Go package', () => {
  const files = {
    'go.mod': 'module example.com/x\n',
    'ask/ask.go': ASK,
    ...others(
      160,
      '\tquestionN := "What is N?"\n\tgot := Ask(openai.NewClient(), questionN)\n\tif got != "N" {\n\t\tt.Errorf("got %q", got)\n\t}\n'
    ),
  };
  const work = () => verdictsOf({ files, file: 'ask/ask.go' });
  expect(timeOf(work)).toBeLessThan(8_000);
});
