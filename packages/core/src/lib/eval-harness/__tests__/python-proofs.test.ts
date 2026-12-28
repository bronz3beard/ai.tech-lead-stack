import { pythonTests } from '../python-tests';
import { type Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

const FILE = 'app/ask.py';
const REPO: Files = {
  'app/__init__.py': '',
  [FILE]: `from openai import OpenAI

from app.prompts import load_prompt

client = OpenAI()


def model_name():
    return "gpt-6.2-sol"


class Asker:
    def __init__(self, model=None):
        self.model = model or model_name()

    def ask(self, q):
        res = client.responses.create(model=self.model, input=load_prompt() + q)
        open("a.txt", "w").write(res.output_text)
        return res.output_text


def ask(q):
    return Asker().ask(q)
`,
  'app/prompts.py': 'def load_prompt():\n    return open("p.md").read()\n',
  'app/db.py': 'def save(text):\n    pass\n',
  'app/service.py': `from app.ask import ask
from app.db import save


def run(q):
    answer = ask(q)
    save(answer)
    return answer


def title(q):
    return q.title()
`,
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest\n',
};
const TEST = 'tests/test_ask.py';
const gate = (files: Files) => stateOf({ ...REPO, ...files }, FILE, 'CL-GATE');
const evalState = (files: Files) =>
  stateOf({ ...REPO, ...files }, FILE, 'CL-EVAL');
const USE = 'import pytest\nimport unittest\nfrom app.ask import ask\n\n';

/** The processor time for the proofs of a test file and a `conftest.py`. */
const timeFor = (text: string, conftest = '') =>
  timeOf(() =>
    pythonTests({
      texts: Object.entries({
        [FILE]: REPO[FILE],
        [TEST]: `${USE}def test_ask():\n    ask("q")\n${text}`,
        'tests/conftest.py': conftest,
      }).map(([file, content]) => ({ file, text: content })),
      unread: [],
      projects: [''],
      calls: [{ file: FILE, line: 18 }],
    })
  );
/** One megabyte of the same text. */
const big = (text: string) => text.repeat(1_000_000 / text.length);

describe('a Python test that surely runs', () => {
  it.each<[string, string]>([
    ['a function', 'def test_ask():\n    assert ask("q")\n'],
    [
      'a method of a class with a name of pytest',
      'class TestAsk:\n    def test_ask(self):\n        assert ask("q")\n',
    ],
    [
      'a method of a TestCase',
      'class AskCase(unittest.TestCase):\n    def test_ask(self):\n        self.assertTrue(ask("q"))\n',
    ],
    [
      'one with marks that leave nothing out',
      '@pytest.mark.parametrize("q", ["a", "b"])\n@pytest.mark.asyncio\nasync def test_ask(q):\n    assert ask(q)\n',
    ],
    [
      'one with a text over many lines',
      'def test_ask():\n    q = """\nRate this.\n"""\n    assert ask(q)\n',
    ],
    [
      'one whose words only sound like a skip',
      'def test_ask():\n    rows = ask("skip()")  # pytest.skip()\n    assert rows.page(skip=0)\n',
    ],
    [
      'one that uses a class which is no test class',
      'class TestData:\n    __test__ = False\n\n\ndef test_ask():\n    assert ask(TestData())\n',
    ],
    [
      'one next to another that is left out',
      '@unittest.skip("later")\ndef test_a():\n    pass\n\n\ndef test_ask():\n    assert ask("q")\n',
    ],
    [
      'one next to a mark that it does not have',
      'needs_key = pytest.mark.skipif(not KEY, reason="no key")\n\n\n@needs_key\ndef test_live():\n    ask("q")\n\n\ndef test_ask():\n    assert ask("q")\n',
    ],
  ])('is a proof: %s', async (_, text) => {
    expect(await gate({ [TEST]: USE + text })).toBe('present');
  });

  const helper = {
    'tests/__init__.py': '',
    'tests/helpers.py':
      'import os\nimport pytest\n\nneeds_key = pytest.mark.skipif(not os.getenv("KEY"), reason="no key")\n\n\nclass LiveCase:\n    def setup_method(self):\n        pytest.skip("no key")\n',
  };
  it.each<[string, string, Files?]>([
    ['no test at all', 'ask("q")\n'],
    ['only a helper', 'def make():\n    return ask("q")\n'],
    [
      'a fixture with the name of a test',
      '@pytest.fixture\ndef test_answer():\n    return ask("q")\n',
    ],
    ['a test under an if', 'if KEY:\n    def test_ask():\n        ask("q")\n'],
    [
      'a test in a function',
      'def make():\n    def test_ask():\n        ask("q")\n',
    ],
    [
      'a test in a class that no runner takes',
      'class Asks:\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'a class with an __init__',
      'class TestAsk:\n    def __init__(self):\n        pass\n\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'a class that is no test class',
      'class TestAsk:\n    __test__ = False\n\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'a file that is no test file',
      '__test__ = False\n\n\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'unittest.skip',
      '@unittest.skip("later")\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'unittest.skipIf',
      'class AskCase(unittest.TestCase):\n    @unittest.skipIf(not KEY, "no key")\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'unittest.skipUnless on the class',
      '@unittest.skipUnless(KEY, "no key")\nclass AskCase(unittest.TestCase):\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'an expected failure',
      'class AskCase(unittest.TestCase):\n    @unittest.expectedFailure\n    def test_ask(self):\n        ask("q")\n',
    ],
    ['xfail', '@pytest.mark.xfail\ndef test_ask():\n    ask("q")\n'],
    [
      'a mark for the whole file',
      'pytestmark = pytest.mark.skipif(not KEY, reason="no key")\n\n\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a mark in a list for the whole file',
      'pytestmark = [\n    pytest.mark.asyncio,\n    pytest.mark.skip(reason="later"),\n]\n\n\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a mark for the whole class',
      'class TestAsk:\n    pytestmark = pytest.mark.skip\n\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'a mark with a name of its own',
      'needs_key = pytest.mark.skipif(not KEY, reason="no key")\n\n\n@needs_key\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a skip with another name',
      'from unittest import skip as later\n\n\n@later("")\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a mark that cannot be read',
      '@getattr(pytest.mark, NAME)\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a mark from a helper',
      'from tests.helpers import needs_key\n\n\n@needs_key\ndef test_ask():\n    ask("q")\n',
      helper,
    ],
    [
      'a base class that leaves it out',
      'from tests.helpers import LiveCase\n\n\nclass TestAsk(LiveCase):\n    def test_ask(self):\n        ask("q")\n',
      helper,
    ],
    [
      'a skip in the test',
      'def test_ask():\n    if not KEY:\n        pytest.skip("no key")\n    ask("q")\n',
    ],
    [
      'a skip in its set-up',
      'class AskCase(unittest.TestCase):\n    def setUp(self):\n        if not KEY:\n            self.skipTest("no key")\n\n    def test_ask(self):\n        ask("q")\n',
    ],
    [
      'a skip in a fixture that it takes',
      '@pytest.fixture\ndef key():\n    if not KEY:\n        pytest.skip("no key")\n    return KEY\n\n\ndef test_ask(key):\n    ask("q")\n',
    ],
    [
      'a skip in a fixture that it names in a string',
      '@pytest.mark.usefixtures("key")\ndef test_ask():\n    ask("q")\n',
      {
        'tests/conftest.py':
          '@pytest.fixture\ndef key():\n    raise unittest.SkipTest("no key")\n',
      },
    ],
    [
      'a skip in a fixture for all',
      'def test_ask():\n    ask("q")\n',
      {
        'tests/conftest.py':
          '@pytest.fixture(autouse=True)\ndef key():\n    if not KEY:\n        pytest.skip("no key")\n',
      },
    ],
    [
      'a hook that leaves tests out',
      'def test_ask():\n    ask("q")\n',
      {
        'tests/conftest.py':
          'def pytest_collection_modifyitems(items):\n    for item in items:\n        item.add_marker(pytest.mark.skip)\n',
      },
    ],
    [
      'a package that need not be there',
      'openai = pytest.importorskip("openai")\n\n\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'a file left out when it is loaded',
      'if not KEY:\n    pytest.skip("no key", allow_module_level=True)\n\n\ndef test_ask():\n    ask("q")\n',
    ],
    [
      'an async test that nothing runs',
      'async def test_ask():\n    ask("q")\n',
    ],
    [
      'a test that runs, but not for this code',
      '@unittest.skip("later")\ndef test_ask():\n    ask("q")\n\n\ndef test_other():\n    assert 1 + 1 == 2\n',
    ],
  ])('is no proof with %s', async (_, text, more = {}) => {
    expect(await gate({ [TEST]: USE + text, ...more })).toBe(`unknown ${TEST}`);
  });

  it.each<[string, string, string]>([
    ['is one that runs', 'def test_a():\n    ask("q")\n', 'present'],
    [
      'asks for a key first, as a person starts it',
      '@unittest.skipIf(not KEY, "no key")\ndef test_a():\n    ask("q")\n',
      'present',
    ],
    [
      'is switched off',
      '@unittest.skip("later")\ndef test_a():\n    ask("q")\n',
      'unknown',
    ],
  ])('an eval that %s', async (_, text, want) => {
    const file = 'evals/test_answers.py';
    const state = await evalState({ [file]: USE + text });
    expect(state).toBe(want === 'present' ? want : `unknown ${file}`);
  });

  it.each<[string, string]>([
    ['open brackets', big('(')],
    ['decorators', big('@a\n')],
    ['functions', big('def test_a():\n    b()\n')],
    ['names in a row', `${big('a, ')}a = 1\n`],
    [
      'tests that call each other',
      Array.from(
        { length: 12_000 },
        (_, i) =>
          `def test_a${i}():\n    b${i}()\ndef b${i}():\n    b${i + 1}()\n`
      ).join(''),
    ],
  ])('stays fast on many %s', (_, text) => {
    expect(timeFor(text)).toBeLessThan(4_000);
  });
});
