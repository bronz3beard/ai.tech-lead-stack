/** Why an eval or a test is no proof, beside its file. */
import { CASES } from './fixtures/language-cases';
import { ciText, verdictsOf, WF } from './fixtures/verdicts-of';

const said = (name: string, files: Record<string, string>) => {
  const { file, code, project, run } = CASES[name];
  const all = { ...project, [file]: code, ...files };
  return verdictsOf({ files: all, file, ci: ciText([run]) });
};
const go = (code: string) =>
  `package main\nimport "example.com/x/ask"\nfunc main() { ${code} }\n`;

describe('an eval that is no proof says why', () => {
  it.each<[string, string, string, string]>([
    [
      'it only shows or keeps its answers',
      'Go',
      'evals/main.go',
      go('fmt.Println(ask.Ask(c, "q"))'),
    ],
    [
      'it only looks whether there is an answer',
      'Go',
      'evals/main.go',
      go('if ask.Ask(c, "q") == "" { panic("no answer") }'),
    ],
    [
      'it only looks whether there is an answer',
      'Ruby',
      'spec/evals/ask_eval_spec.rb',
      'require "ask"\nRSpec.describe Asker do\n  it("a") { expect(Asker.new.ask(c, "q")).not_to be_empty }\nend\n',
    ],
    // A stand-in, whatever it is called.
    [
      'its model is faked',
      'Go',
      'evals/main.go',
      `${go('check(ask.Ask(canned{}, "q"))')}type canned struct{}\n`,
    ],
    [
      'its model is faked',
      'Kotlin',
      'src/test/kotlin/evals/AnswersEval.kt',
      'package evals\nimport shop.ask\nclass Canned : OpenAIClient { }\nclass AnswersEval { @Test fun a() { println(ask(Canned(), "q")) } }\n',
    ],
    [
      'a name in it says that its model may be faked',
      'Go',
      'evals/main.go',
      go('check(ask.Ask(fakeClient, "q"))'),
    ],
    [
      'a part of it is switched off',
      'Ruby',
      'spec/evals/ask_eval_spec.rb',
      'require "ask"\nRSpec.describe Asker do\n  it("a") { expect(Asker.new.ask(c, "q")).to eq "a" }\nend\nRSpec.xdescribe Asker do\nend\n',
    ],
    [
      'nothing was found that runs it',
      'Go',
      'evals/ask.go',
      go('check(ask.Ask(c, "q"))').replace('main()', 'Run()'),
    ],
    [
      'it is perhaps no eval',
      'Go',
      'cmd/evaluate/main.go',
      go('check(ask.Ask(c, "q"))'),
    ],
    [
      'it is perhaps no eval',
      'Go',
      'evals/main.go',
      go(
        'http.HandleFunc("/v1", func() { check(ask.Ask(c, "q")) }); http.ListenAndServe(":80", nil)'
      ),
    ],
    // A test that takes its key from whoever runs it.
    [
      'it may ask the real model, but is perhaps no eval',
      'Go',
      'ask/live_test.go',
      'package ask\nfunc TestLive(t *testing.T) {\n\tc := openai.NewClient(os.Getenv("OPENAI_API_KEY"))\n\tcheck(t, Ask(c, "q"))\n}\n',
    ],
  ])('%s: %s, %s', (reason, name, file, text) => {
    expect(said(name, { [file]: text })['CL-EVAL']).toBe(
      `unknown ${file}: ${reason}`
    );
  });
  // `python-proofs.ts` says yes or no, and not why.
  it('of a Python eval only that nothing was seen', () => {
    const [file, eval_] = ['app/ask.py', 'evals/run.py'];
    const got = verdictsOf({
      files: {
        [file]:
          'from openai import OpenAI\ndef ask(q):\n    return OpenAI().responses.create(input=q)\n',
        [eval_]: 'from app.ask import ask\nprint(ask("q"))\n',
      },
      file,
      pythonLinks: new Map([[eval_, [file]]]),
      pythonProves: () => () => false,
    });
    expect(got['CL-EVAL']).toBe(
      `unknown ${eval_}: it was not seen to ask the real model and judge its answers`
    );
  });
  it('but not where the file does not ask for the call', () => {
    const files = { 'evals/main.go': go('http.Get("http://localhost/")') };
    expect(said('Go', files)['CL-EVAL']).toBe('unknown evals/main.go');
  });
});

/** Code that leaves before the call without a question, and its test. */
const LEAVES: Record<string, [string, (q: string) => string]> = {
  Go: [
    'package ask\nimport "github.com/openai/openai-go"\nfunc Ask(c openai.Client, q string) string {\n\tif q == "" {\n\t\treturn ""\n\t}\n\treturn c.Responses.New(ctx, openai.Params{Input: q}).OutputText()\n}\n',
    (q) =>
      `package ask\nfunc TestAsk(t *testing.T) { check(t, Ask(c, ${q})) }\n`,
  ],
  Java: [
    'package shop;\nimport com.openai.client.OpenAIClient;\nclass Ask {\n  static String ask(OpenAIClient c, String q) {\n    if (q.isBlank()) return "";\n    return c.responses().create(params(q)).text();\n  }\n}\n',
    (q) =>
      `package shop;\nclass AskTest { @Test void a() { assertEquals("", Ask.ask(c, ${q})); } }\n`,
  ],
  Ruby: [
    'require "openai"\nclass Asker\n  def ask(client, q)\n    return "" if q.empty?\n    client.responses.create(input: q).output_text\n  end\nend\n',
    (q) =>
      `require "ask"\nRSpec.describe Asker do\n  it("a") { expect(Asker.new.ask(c, ${q})).to eq "" }\nend\n`,
  ],
};
describe.each(Object.entries(LEAVES))(
  'a test that is no proof says why: %s',
  (name, [code, testOf]) => {
    const { file, test } = CASES[name];
    const gate = (q: string) =>
      said(name, { [file]: code, [test[0]]: testOf(q) })['CL-GATE'];
    it('only an empty text', () => {
      expect(gate('""')).toBe(
        `unknown ${WF} ${test[0]}: it may end before the model is asked`
      );
    });
    it('a real question', () => {
      expect(gate('"q"')).toBe(`present ${WF} ${test[0]}`);
    });
  }
);
it('says why for the tests in the file of a Rust call', () => {
  const { file } = CASES.Rust;
  const gate = (test: string) =>
    said('Rust', {
      [file]: `use async_openai::Client;\npub async fn ask(c: &Client<C>, q: &str) -> String {\n    if q.is_empty() {\n        return String::new();\n    }\n    c.responses().create(q).await\n}\n#[cfg(test)]\nmod tests {\n    use super::*;\n    #[tokio::test]\n    async fn a() { ${test} }\n}\n`,
    })['CL-GATE'];
  const ends = `unknown ${WF} ${file}: it may end before the model is asked`;
  expect(gate('assert_eq!(ask(&c, "").await, "");')).toBe(ends);
  expect(gate('assert_eq!(ask(&c, "q").await, "a");')).toBe(
    `present ${WF} ${file}`
  );
  expect(gate('assert_eq!(total(1), 1);')).toBe(`unknown ${WF} ${file}`);
});
it('gives no reason to a test that asks a question somewhere else', () => {
  const { file, test } = CASES.Go;
  const [code, testOf] = LEAVES.Go;
  const text = `${testOf('""')}func ask(t *testing.T) { check(t, Ask(c, "q")) }\n`;
  expect(said('Go', { [file]: code, [test[0]]: text })['CL-GATE']).toBe(
    `unknown ${WF} ${test[0]}`
  );
});
