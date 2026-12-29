import { pythonTests } from '../python-tests';
import type { Files } from './fixtures/graph-of';
import { plainStateOf as stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

const FILE = 'app/ask.py';
const REPO: Files = {
  'app/__init__.py': '',
  [FILE]: `from openai import OpenAI

client = OpenAI()


def ask(q):
    res = client.responses.create(model="gpt-6.2-sol", input=q)
    open("a.txt", "w").write(res.output_text)
    return res.output_text


def title(q):
    return q.title()
`,
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest\n',
};
const OPEN = 'raise NotImplementedError("Not written yet")';
const HEAD = 'import pytest\n\nfrom app.ask import ask, title\n\n\n';
const ASKS = 'def test_asks():\n    assert ask("q") == "a"\n\n\n';
const TITLE = 'def test_title():\n    assert title("q") == "Q"\n\n\n';
const LATER = `def test_later():\n    ${OPEN}\n\n\n`;

describe.each([
  ['test', 'CL-GATE', 'tests/test_ask.py'],
  ['eval', 'CL-EVAL', 'evals/test_ask.py'],
])('a Python %s that a person still has to finish', (_, check, own) => {
  const state = (text: string) =>
    stateOf({ ...REPO, [own]: HEAD + text }, FILE, check);

  it.each<[string, string]>([
    ['behind it', ASKS + LATER],
    [
      'before it, in a class',
      `class TestAsk:\n    def test_later(self):\n        # one more\n        ${OPEN}\n\n    def test_asks(self):\n        assert ask("q") == "a"\n`,
    ],
    [
      'that asks the same',
      `${ASKS}def test_later():\n    answer = ask("r")\n    ${OPEN}\n`,
    ],
    [
      'with rows over more lines',
      `@pytest.mark.parametrize(\n    "q",\n    ["a", "b"],\n)\ndef test_later(\n    q,\n):\n    ${OPEN}\n\n\n${ASKS}`,
    ],
    [
      'with a helper of its own',
      `def answer(q):\n    ${OPEN}\n\n\ndef test_later():\n    assert answer("q") == "a"\n\n\n${ASKS}`,
    ],
  ])('counts by a written case with an open one %s', async (_, text) => {
    expect(await state(text)).toBe('present');
  });

  it.each<[string, string]>([
    ['one', LATER],
    [
      'one that asks',
      `def test_later():\n    answer = ask("q")\n    ${OPEN}\n`,
    ],
    [
      'two, in a class',
      `class TestAsk:\n    def test_a(self):\n        ${OPEN}\n\n    def test_b(self):\n        ${OPEN}\n`,
    ],
  ])('is not there with nothing but open cases: %s', async (_, text) => {
    expect(await state(text)).toBe('gap');
  });

  it.each<[string, string]>([
    [
      'the open case asks',
      `${TITLE}def test_asks():\n    answer = ask("q")\n    ${OPEN}\n`,
    ],
    [
      'the open case has the import',
      `def test_sum():\n    assert 1 + 1 == 2\n\n\ndef test_asks():\n    from app.ask import ask\n\n    ${OPEN}\n`,
    ],
    [
      'the helper of the written case is open',
      `def answer(q):\n    text = ask(q)\n    ${OPEN}\n\n\ndef test_asks():\n    assert answer("q") == "a"\n`,
    ],
    [
      'the set-up of the written case is open',
      `class TestAsk:\n    def setup_method(self):\n        ${OPEN}\n\n    def test_asks(self):\n        assert ask("q") == "a"\n`,
    ],
  ])('leaves it in doubt when only %s', async (_, text) => {
    expect(await state(text)).toBe(`unknown ${own}`);
  });

  it('is finished when the words stand in a comment or in a value', async () => {
    const text =
      'def test_asks():\n    # Not written yet: a case in French\n    assert ask("q") != "Not written yet"\n';
    expect(await state(text)).toBe('present');
  });
});

it('takes an open fixture for all tests in a conftest.py for a doubt', async () => {
  const files = {
    ...REPO,
    'tests/test_ask.py': HEAD + ASKS,
    'tests/conftest.py': `import pytest\n\n\n@pytest.fixture(autouse=True)\ndef model():\n    ${OPEN}\n`,
  };
  expect(await stateOf(files, FILE, 'CL-GATE')).toBe(
    'unknown tests/test_ask.py'
  );
});

describe('a Python script for an eval', () => {
  const state = (answer: string) =>
    stateOf(
      {
        ...REPO,
        'evals/eval_ask.py': `import json\nimport sys\n\nfrom app.ask import ask\n\n\ndef answer(question):\n    ${answer}\n\n\nwith open("cases.json") as file:\n    cases = json.load(file)\nfor case in cases:\n    assert answer(case["input"]) == "a"\n`,
      },
      FILE,
      'CL-EVAL'
    );
  it('is not there before its answer is written', async () => {
    expect(await state(OPEN)).toBe('gap');
    expect(await state('return ask(question)')).toBe('present');
  });
});

it('stays fast on a long file with open tests', () => {
  const helpers = Array.from(
    { length: 20_000 },
    (_, i) => `def a${i}():\n    return a${i + 1}()\n`
  );
  for (const text of [
    `${helpers.join('')}def test_x():\n    a0()\n    ${OPEN}\n${ASKS}`,
    `${`def test_y():\n    ask()\n    ${OPEN}\n`.repeat(12_000)}${ASKS}`,
    `def test_y():\n${`    ${OPEN}\n`.repeat(20_000)}${ASKS}`,
  ]) {
    const files = { ...REPO, 'tests/test_ask.py': HEAD + text };
    const time = timeOf(() =>
      pythonTests({
        texts: Object.entries(files).map(([file, text]) => ({ file, text })),
        unread: [],
        projects: [''],
        calls: [{ file: FILE, line: 7 }],
      }).proves('tests/test_ask.py')({ file: FILE, line: 7 })
    );
    expect(time).toBeLessThan(16_000);
  }
});
