import { pythonTests } from '../python-tests';
import { type Files } from './fixtures/graph-of';
import { plainStateOf as stateOf } from './fixtures/state-of';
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
    [
      'is one that runs',
      'def test_a():\n    assert ask("q") == "a"\n',
      'present',
    ],
    [
      'asks for a key first, as a person starts it',
      '@unittest.skipIf(not KEY, "no key")\ndef test_a():\n    assert ask("q") == "a"\n',
      'present',
    ],
    [
      'is switched off',
      '@unittest.skip("later")\ndef test_a():\n    assert ask("q") == "a"\n',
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
    expect(timeFor(text)).toBeLessThan(16_000);
  });

  const HOOK = 'def pytest_collection_modifyitems(config, items):\n';
  const EACH = `${HOOK}    skip = pytest.mark.skip(reason="slow")\n    for item in items:\n`;
  /** What a project says about its tests, whether that leaves out a test with
   * no mark, and whether one with `@pytest.mark.slow`. */
  it.each<[string, Files, boolean, boolean]>([
    [
      'a hook asks for a mark',
      {
        'tests/conftest.py': `${EACH}        if "slow" in item.keywords and not config.getoption("--slow"):\n            item.add_marker(skip)\n`,
      },
      false,
      true,
    ],
    [
      'a hook asks for the mark by a method',
      {
        'tests/conftest.py':
          'def pytest_runtest_setup(item):\n    if item.get_closest_marker("slow") is not None:\n        pytest.skip("slow")\n',
      },
      false,
      true,
    ],
    [
      'a hook asks for a mark from a list',
      {
        'tests/conftest.py': `MARKS = ["slow", "gpu"]\n\n\n${EACH}        for mark in MARKS:\n            if mark in item.keywords:\n                item.add_marker(skip)\n`,
      },
      false,
      true,
    ],
    [
      'a hook asks for a mark that is set elsewhere',
      {
        'tests/conftest.py': `${EACH}        if config.getini("mark") in item.keywords:\n            item.add_marker(skip)\n`,
      },
      false,
      true,
    ],
    [
      'a hook leaves out each test without a mark',
      {
        'tests/conftest.py': `${EACH}        if "fast" not in item.keywords:\n            item.add_marker(skip)\n`,
      },
      true,
      true,
    ],
    [
      'a hook goes on early',
      {
        'tests/conftest.py': `${EACH}        if "fast" in item.keywords:\n            continue\n        item.add_marker(skip)\n`,
      },
      true,
      true,
    ],
    [
      'a hook has the skip in the other branch',
      {
        'tests/conftest.py': `${EACH}        if "fast" in item.keywords:\n            pass\n        else:\n            item.add_marker(skip)\n`,
      },
      true,
      true,
    ],
    [
      'a hook takes tests out of the list',
      {
        'tests/conftest.py': `${HOOK}    items[:] = [i for i in items if "slow" not in i.keywords]\n`,
      },
      true,
      true,
    ],
    [
      'a hook leaves that to a helper',
      {
        'tests/conftest.py': `def drop(item):\n    pytest.skip("slow")\n\n\n${HOOK}    for item in items:\n        if "x" in item.keywords:\n            print(item)\n        drop(item)\n`,
      },
      true,
      true,
    ],
    [
      'a hook does so in the folder of other tests',
      {
        'tests/a/conftest.py': `${HOOK}    items.clear()\n`,
        'tests/a/test_a.py': `${USE}def test_a():\n    ask("q")\n`,
      },
      false,
      false,
    ],
    [
      'a hook only gives marks',
      {
        'tests/conftest.py': `${HOOK}    for item in items:\n        item.add_marker(pytest.mark.asyncio)\n`,
      },
      false,
      false,
    ],
    [
      'the settings leave out a mark',
      {
        'pytest.ini': '[pytest]\naddopts = -ra -m "not slow and not gpu"\n',
      },
      false,
      true,
    ],
    [
      'the settings leave out a mark that a hook gives',
      {
        'pyproject.toml':
          '[tool.pytest.ini_options]\naddopts = ["-ra", "-m", "not live"]\n',
        'tests/conftest.py': `${HOOK}    for item in items:\n        item.add_marker(pytest.mark.live)\n`,
      },
      true,
      true,
    ],
    [
      'the settings take only tests with a mark',
      { 'pytest.ini': '[pytest]\naddopts = -m fast\n' },
      true,
      true,
    ],
    [
      'the settings leave out nothing',
      {
        'pytest.ini':
          '[pytest]\naddopts = -ra\nmarkers =\n    slow: use -m "not slow"\n',
      },
      false,
      false,
    ],
    [
      'another file is left out',
      {
        'tests/conftest.py':
          'collect_ignore = []\nif sys.platform == "win32":\n    collect_ignore.extend(["test_unix.py", "gpu"])\n',
      },
      false,
      false,
    ],
    [
      'the file is left out',
      { 'tests/conftest.py': 'collect_ignore = ["test_ask.py"]\n' },
      true,
      true,
    ],
    [
      'files with such a name are left out',
      { 'tests/conftest.py': 'collect_ignore_glob = ["*_ask.py"]\n' },
      true,
      true,
    ],
    [
      'the files to leave out are worked out',
      { 'tests/conftest.py': 'collect_ignore = list(files_to_leave())\n' },
      true,
      true,
    ],
  ])('when %s', async (_, more, isOut, isSlowOut) => {
    const test = 'def test_ask():\n    assert ask("q")\n';
    const slow = `@pytest.mark.slow\n${test}`;
    const want = (isLeft: boolean) => (isLeft ? `unknown ${TEST}` : 'present');
    expect([
      await gate({ ...more, [TEST]: USE + test }),
      await gate({ ...more, [TEST]: USE + slow }),
    ]).toEqual([want(isOut), want(isSlowOut)]);
  });

  it('stays fast on many addresses of Django in one line', () => {
    const routes = Array.from(
      { length: 16_000 },
      (_, i) => `path("a${i}/", ask), `
    );
    const texts = Object.entries({
      [FILE]: REPO[FILE],
      'app/settings.py': 'ROOT_URLCONF = "app.urls"\n',
      'app/urls.py': `from app.ask import ask\nurlpatterns = [${routes.join('')}]\n`,
      [TEST]: 'def test_ask(client):\n    client.post("/a1/", {"q": "a"})\n',
    }).map(([file, text]) => ({ file, text }));
    const call = { file: FILE, line: 18 };
    const proves = () =>
      pythonTests({ texts, unread: [], projects: [''], calls: [call] }).proves(
        TEST
      )(call);
    expect(timeOf(proves)).toBeLessThan(4_000);
  });

  it('stays fast on a hook that asks for many marks', () => {
    const ask = '    if "slow" in item.keywords:\n        pytest.skip("")\n';
    const hook = `def pytest_runtest_setup(item):\n${big(ask)}`;
    expect(timeFor('', hook)).toBeLessThan(16_000);
  });
});

const NEW = `import sys
from unittest import TestCase, mock
from unittest.mock import AsyncMock, Mock, patch

import pytest

import app.ask
import app.service as service
from app import db
from app.ask import Asker, ask
from app.service import run

`;
const MODULE = 'app.ask';

describe('a Python test that replaces something', () => {
  it.each<[string, string, Files?]>([
    [
      'the client',
      '@patch("app.ask.client")\ndef test_ask(client):\n    assert ask("q")\n',
    ],
    [
      'the client, with a method behind it',
      'def test_ask(mocker):\n    mocker.patch("app.ask.client.responses.create", return_value=1)\n    assert ask("q")\n',
    ],
    [
      'the library',
      '@mock.patch("openai.OpenAI")\ndef test_ask(library):\n    assert ask("q")\n',
    ],
    [
      'the library where the code uses it',
      'def test_ask():\n    with patch("app.ask.OpenAI") as library:\n        assert ask("q")\n',
    ],
    [
      'the library as an object',
      'def test_ask(monkeypatch):\n    monkeypatch.setattr(openai.resources.Responses, "create", fake)\n    assert ask("q")\n',
    ],
    [
      'a function that the call does not go through',
      '@patch("app.ask.load_prompt", return_value="x")\n@patch.object(app.ask, "model_name")\ndef test_ask(name, prompt):\n    assert ask("q")\n',
    ],
    [
      'what else the code around it does',
      '@patch("app.service.save")\n@patch.object(db, "save")\ndef test_run(a, b):\n    assert run("q")\n',
    ],
    [
      'an environment variable and a clock',
      '@patch.dict("os.environ", {"KEY": "x"})\n@patch.dict(os.environ, KEY="x")\n@patch("time.sleep")\ndef test_ask(sleep, monkeypatch):\n    monkeypatch.setenv("KEY", "x")\n    assert ask("q")\n',
    ],
    [
      'the AI code only in another test',
      '@patch("app.service.ask", return_value="x")\ndef test_run(ask_mock):\n    assert run("q")\n\n\ndef test_ask():\n    assert ask("q")\n',
    ],
    [
      'nothing: it sends a request with that name',
      'def test_ask(client):\n    client.patch(f"/items/{1}")\n    client.patch(url)\n    assert ask("q")\n',
    ],
    [
      'what a mock of its own gives back',
      'def test_ask():\n    fake = Mock()\n    fake.responses.create.return_value = 1\n    assert Asker(fake).ask("q")\n',
    ],
  ])('proves the call when it is %s', async (_, text, more = {}) => {
    expect(await gate({ [TEST]: NEW + text, ...more })).toBe('present');
  });

  it.each<[string, string, Files?]>([
    [
      '@patch on the function',
      '@patch("app.ask.ask", return_value="x")\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      '@patch where another file uses it',
      '@patch("app.service.ask", return_value="x")\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      '@mock.patch on the class',
      '@mock.patch("app.ask.Asker")\ndef test_ask(m):\n    assert ask("q")\n',
    ],
    [
      '@patch on a method, for the whole class',
      '@patch("app.ask.Asker.ask", return_value="x")\nclass AskCase(TestCase):\n    def test_ask(self, m):\n        assert ask("q")\n',
    ],
    [
      '@patch.object on a class',
      '@patch.object(Asker, "ask", return_value="x")\ndef test_ask(m):\n    assert ask("q")\n',
    ],
    [
      '@patch.object on a module',
      '@patch.object(service, "ask", return_value="x")\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      'patch.multiple',
      '@patch.multiple("app.ask", Asker=Mock(), client=Mock())\ndef test_ask():\n    assert ask("q")\n',
    ],
    [
      'with patch',
      'def test_run():\n    with patch("app.service.ask") as m:\n        assert run("q")\n',
    ],
    [
      'with patch over many lines',
      'def test_run():\n    with (\n        patch("app.service.save"),\n        patch(\n            "app.service.ask",\n            return_value="x",\n        ),\n    ):\n        assert run("q")\n',
    ],
    [
      'a patch that starts in setUp',
      'class AskCase(TestCase):\n    def setUp(self):\n        self.patcher = patch("app.service.ask")\n        self.patcher.start()\n\n    def test_run(self):\n        assert run("q")\n',
    ],
    [
      'mocker.patch',
      'def test_run(mocker):\n    mocker.patch("app.service.ask", return_value="x")\n    assert run("q")\n',
    ],
    [
      'mocker.patch.object',
      'def test_run(mocker):\n    mocker.patch.object(app.ask.Asker, "ask")\n    assert run("q")\n',
    ],
    [
      'monkeypatch.setattr with a path',
      'def test_run(monkeypatch):\n    monkeypatch.setattr("app.service.ask", lambda q: "x")\n    assert run("q")\n',
    ],
    [
      'monkeypatch.setattr with an object',
      'def test_run(monkeypatch):\n    monkeypatch.setattr(service, "ask", lambda q: "x")\n    assert run("q")\n',
    ],
    [
      'an assignment',
      'def test_run():\n    service.ask = lambda q: "x"\n    assert run("q")\n',
    ],
    [
      'an assignment to a method of a value',
      'def test_ask():\n    asker = Asker()\n    asker.ask = Mock(return_value="x")\n    assert asker.ask("q")\n',
    ],
    [
      'sys.modules',
      'def test_run():\n    sys.modules["app.ask"] = Mock()\n    assert run("q")\n',
    ],
    [
      'patch.dict of sys.modules',
      '@patch.dict("sys.modules", {"app.ask": Mock()})\ndef test_run():\n    assert run("q")\n',
    ],
    [
      'dependency_overrides',
      'from app.api import answer, get_asker\n\n\ndef test_answer():\n    api.dependency_overrides[get_asker] = Mock\n    assert answer("q")\n',
      {
        'app/api.py':
          'from app.ask import Asker\n\n\ndef get_asker():\n    return Asker()\n\n\ndef answer(q):\n    return get_asker().ask(q)\n',
      },
    ],
    [
      'a target in a constant',
      `TARGET = "${MODULE}"\n\n\n@patch(f"{TARGET}.ask")\n@patch(TARGET + ".Asker")\ndef test_run(a, b):\n    assert run("q")\n`,
    ],
    [
      'a target that cannot be read',
      '@patch(target_of("ask"))\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      'a patch with another name',
      'from unittest.mock import patch as replace\n\n\n@replace("app.service.ask")\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      'a fixture that patches',
      '@pytest.fixture\ndef fake(mocker):\n    return mocker.patch("app.service.ask")\n\n\ndef test_run(fake):\n    assert run("q")\n',
    ],
    [
      'a fixture for all in conftest.py',
      'def test_run():\n    assert run("q")\n',
      {
        'tests/conftest.py':
          'import pytest\n\n\n@pytest.fixture(autouse=True)\ndef fake(monkeypatch):\n    monkeypatch.setattr("app.ask.Asker.ask", lambda self, q: "x")\n',
      },
    ],
    [
      'a fixture for all from another file',
      'def test_run():\n    assert run("q")\n',
      {
        'tests/__init__.py': '',
        'tests/conftest.py': 'from tests.fakes import fake\n',
        'tests/fakes.py':
          'import pytest\n\n\n@pytest.fixture(autouse=True)\ndef fake(mocker):\n    mocker.patch("app.service.ask")\n',
      },
    ],
    [
      'a fixture from a plugin',
      'def test_run(fake):\n    assert run("q")\n',
      {
        'tests/__init__.py': '',
        'tests/conftest.py': 'pytest_plugins = ["tests.fakes"]\n',
        'tests/fakes.py':
          'import pytest\n\n\n@pytest.fixture\ndef fake(mocker):\n    mocker.patch("app.service.ask")\n',
      },
    ],
    [
      'a fixture from all that a file has',
      'def test_run(fake):\n    assert run("q")\n',
      {
        'tests/__init__.py': '',
        'tests/conftest.py': 'from tests.fakes import *\n',
        'tests/fakes.py':
          'import pytest\n\n\n@pytest.fixture\ndef fake(mocker):\n    mocker.patch("app.service.ask")\n',
      },
    ],
    [
      'a helper of the app',
      'from app.fakes import fake_ask\n\n\ndef test_run():\n    with fake_ask():\n        assert run("q")\n',
      {
        'app/fakes.py':
          'from unittest.mock import patch\n\n\ndef fake_ask():\n    return patch("app.service.ask")\n',
      },
    ],
    [
      'patch handed to another function',
      'fake = partial(patch, "app.service.ask")\n\n\n@fake()\ndef test_run(m):\n    assert run("q")\n',
    ],
    [
      'flexmock',
      'from flexmock import flexmock\n\n\ndef test_run():\n    flexmock(service).should_receive("ask")\n    assert run("q")\n',
    ],
    [
      'a fixture for all but the tests with a mark',
      'def test_run():\n    assert run("q")\n',
      {
        'tests/conftest.py':
          'import pytest\n\n\n@pytest.fixture(autouse=True)\ndef fake(request, monkeypatch):\n    if "live" in request.keywords:\n        return\n    monkeypatch.setattr("app.ask.Asker.ask", lambda self, q: "x")\n',
      },
    ],
    [
      'a patch, and only its type from the real file',
      'from app.ask import Answer\n\n\n@patch("app.service.ask", return_value=Answer())\ndef test_run(m):\n    assert run("q")\n\n\ndef test_title():\n    assert service.title("q")\n',
    ],
  ])('proves nothing about the call with %s', async (_, text, more = {}) => {
    expect(await gate({ [TEST]: NEW + text, ...more })).toBe(`unknown ${TEST}`);
  });

  const ALL_FAKE =
    'import pytest\n\n\n@pytest.fixture(autouse=True)\ndef fake(monkeypatch):\n    monkeypatch.setattr("app.ask.Asker.ask", print)\n';
  it.each<[string, Files, string]>([
    [
      'replaces something else',
      {
        'evals/test_a.py': `${USE}def test_a(monkeypatch):\n    monkeypatch.setattr("app.db.save", print)\n    assert ask("q") == "a"\n`,
      },
      'present',
    ],
    [
      'replaces the AI code',
      {
        'evals/test_a.py': `${USE}def test_a(monkeypatch):\n    monkeypatch.setattr("app.ask.Asker.ask", print)\n    assert ask("q") == "a"\n`,
      },
      'unknown evals/test_a.py',
    ],
    [
      'has its fixtures replace it',
      {
        'evals/conftest.py': ALL_FAKE,
        'evals/test_a.py': `${USE}def test_a():\n    assert ask("q") == "a"\n`,
      },
      'unknown evals/conftest.py evals/test_a.py',
    ],
    [
      'is a script next to such fixtures',
      {
        'evals/conftest.py': ALL_FAKE,
        'evals/run.py': `${USE}assert ask("q") == "a"\n`,
      },
      'present',
    ],
  ])('an eval that %s', async (_, files, want) => {
    expect(await evalState(files)).toBe(want);
  });

  it.each<[string, string]>([
    ['patches', big('patch("app.ask.ask")\n')],
    ['patches in patches', big('patch(')],
    ['names behind each other', big('a.a.')],
    ['modules', big('sys.modules[')],
  ])('stays fast on many %s', (_, text) => {
    expect(
      timeFor(`    ${text}`, `def setup_module():\n    ${text}`)
    ).toBeLessThan(16_000);
  });
});
