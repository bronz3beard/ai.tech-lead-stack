import { type Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';

const FILE = 'app/ask.py';
const REPO = {
  'app/__init__.py': '',
  [FILE]:
    'import json\nfrom openai import OpenAI\n\ndef ask(q):\n    res = client.responses.create(model="m", input=q)\n    return json.loads(res.output_text)["status"]\n',
};
const evalState = (files: Files) =>
  stateOf({ ...REPO, ...files }, FILE, 'CL-EVAL');
const USE = 'from app.ask import ask\n';

it.each([
  ['a script', 'evals/answers.py', `${USE}ask("q")\n`],
  [
    'a program',
    'evals/run.py',
    `${USE}def main():\n    ask("q")\n\nif __name__ == "__main__":\n    main()\n`,
  ],
  ['a test', 'evals/test_answers.py', `${USE}def test_a():\n    ask("q")\n`],
])('confirms %s that runs the call', async (_, file, text) => {
  expect(await evalState({ [file]: text })).toBe('present');
});
it.each([
  [
    'an eval of something else',
    'evals/answers.py',
    'import json\njson.loads("1")\n',
  ],
  [
    'product code with such a name',
    'app/eval.py',
    `${USE}def check():\n    return ask("q")\n`,
  ],
  ['data', 'evals/ask.json', '[]'],
])('does not take %s for one', async (_, file, text) => {
  expect(await evalState({ [file]: text })).toBe(`unknown ${file}`);
});
it('does not take a script that the product uses for one', async () => {
  const files = {
    'app/eval.py': `${USE}def check():\n    return ask("q")\n\nprint(check())\n`,
    'app/web.py': 'from app.eval import check\ncheck()\n',
  };
  expect(await evalState(files)).toBe('unknown app/eval.py');
});
it('finds that there is none', async () => {
  expect(await evalState({})).toBe('gap');
});
