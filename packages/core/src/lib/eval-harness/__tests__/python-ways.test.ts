import { pythonTests } from '../python-tests';
import { type Files, graphOf } from './fixtures/graph-of';
import { plainStateOf as stateOf } from './fixtures/state-of';
import { growthOf, MAX_GROWTH, timeOf } from './fixtures/time-of';

const FILE = 'app/ask.py';
const REPO: Files = {
  'app/__init__.py': '',
  [FILE]: `from openai import OpenAI

client = OpenAI()


class Asker:
    def __init__(self, model="gpt-6.2-sol"):
        self.model = model

    def ask(self, q):
        res = client.responses.create(model=self.model, input=q)
        open("a.txt", "w").write(res.output_text)
        return res.output_text

    def label(self):
        return self.model.upper()

    @property
    def answer(self):
        return self.ask("q")


def ask(q):
    return Asker().ask(q)


def shout(q):
    return q.upper()
`,
  'app/service.py': `from app.ask import Asker, ask


def run(q):
    if not q:
        raise ValueError(q)
    return ask(q)


async def arun(q):
    return run(q)


def title(q):
    return q.title()


def describe(asker: Asker) -> str:
    return asker.ask("q")


class Service:
    def __init__(self, asker=None):
        self.asker = asker or Asker()

    def go(self, q):
        return self.asker.ask(q)

    def close(self):
        pass


def make_service():
    return Service()


RUNNERS = {"run": run}
`,
  'app/web.py': `from fastapi import APIRouter, Depends, FastAPI

from app.ask import Asker

app = FastAPI()
router = APIRouter(prefix="/v1")


def get_asker():
    return Asker()


@router.post("/ask")
def post_ask(q: str, asker: Asker = Depends(get_asker)):
    return asker.ask(q)


@router.get("/items/{item_id}/answer")
def get_answer(item_id: int, asker: Asker = Depends(get_asker)):
    return asker.ask(item_id)


@app.get("/health")
def health():
    return "ok"


app.include_router(router)
`,
  'app/site.py': `from flask import Blueprint, Flask

from app.service import run

bp = Blueprint("site", __name__)


@bp.route("/ask/<q>", methods=["POST"])
def answer(q):
    return run(q)


def create_app():
    app = Flask(__name__)
    app.register_blueprint(bp, url_prefix="/api")

    @app.get("/health")
    def health():
        return "ok"

    return app
`,
  'app/cli.py': `import click

from app.service import run


@click.group()
def cli():
    pass


@cli.command()
@click.argument("q")
def answer(q):
    click.echo(run(q))


@cli.command("show-version")
def version():
    click.echo("1")


@click.command()
def main():
    click.echo(run("q"))
`,
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest\n',
};
const TEST = 'tests/test_ask.py';
const HEAD = `import asyncio
import os
import sys
import unittest
from unittest.mock import AsyncMock, Mock, patch

import pytest

import app.service as service
from app import ask as asking
from app.ask import Asker, ask, shout
from app.service import RUNNERS, Service, arun, describe, make_service, run, title

`;
/** Two classes that have the same names for a method and for a value. */
const JOBS: Files = {
  'app/jobs.py': `from app.ask import ask


class Job:
    def __init__(self, q):
        self.q = q

    def run(self):
        return ask(self.q)

    def make(self):
        return ask(self.q)

    def text(self):
        return ask(self.q)


class Note:
    def __init__(self, text):
        self.text = text

    @classmethod
    def make(cls, text):
        return cls(text)

    def show(self):
        return self.text.upper()
`,
};
const gate = (files: Files) => stateOf({ ...REPO, ...files }, FILE, 'CL-GATE');

describe('a Python test that surely comes to the call', () => {
  it.each<[string, string, Files?]>([
    ['calls a function', 'def test_a():\n    assert run("q") == "a"\n'],
    [
      'has parameters',
      '@pytest.mark.parametrize("q, want", [("a", 1), ("b", 2)])\ndef test_a(q, want):\n    answer = run(q)\n    assert answer == want\n',
    ],
    [
      'has the functions as parameters',
      '@pytest.mark.parametrize("fn", [run, title])\ndef test_a(fn):\n    assert fn("q")\n',
    ],
    [
      'is in a class with a set-up',
      'class TestA:\n    def setup_method(self):\n        self.service = Service()\n\n    def test_a(self):\n        assert self.service.go("q")\n',
    ],
    [
      'is in a class with a fixture for all',
      'class TestA:\n    @pytest.fixture(autouse=True)\n    def _service(self):\n        self.service = Service()\n\n    def test_a(self):\n        assert self.service.go("q")\n',
    ],
    [
      'is in a TestCase with setUp',
      'class AskCase(unittest.TestCase):\n    def setUp(self):\n        super().setUp()\n        self.service = make_service()\n\n    def test_a(self):\n        self.assertEqual(self.service.go("q"), "a")\n',
    ],
    [
      'is in a TestCase with setUpClass',
      'class AskCase(unittest.TestCase):\n    @classmethod\n    def setUpClass(cls):\n        cls.service = Service()\n\n    def test_a(self):\n        for q in ("a", "b"):\n            with self.subTest(q=q):\n                self.assertTrue(self.service.go(q))\n',
    ],
    [
      'is in an async TestCase',
      'class AskCase(unittest.IsolatedAsyncioTestCase):\n    async def test_a(self):\n        self.assertEqual(await arun("q"), "a")\n',
    ],
    [
      'takes its set-up and a helper from a base class',
      'from tests.base import Base\n\n\nclass TestA(Base):\n    def test_a(self):\n        assert self.answer("q")\n',
      {
        'tests/__init__.py': '',
        'tests/base.py':
          'from app.service import Service\n\n\nclass Base:\n    def setup_method(self):\n        self.service = Service()\n\n    def answer(self, q):\n        return self.service.go(q)\n',
      },
    ],
    [
      'gets an object from a fixture',
      '@pytest.fixture\ndef asker():\n    return Asker(model="m")\n\n\ndef test_a(asker):\n    assert asker.ask("q") == "a"\n',
    ],
    [
      'gets it from the fixture of a conftest.py',
      'def test_a(service):\n    assert service.go("q")\n',
      {
        'tests/conftest.py':
          'import pytest\n\nfrom app.service import Service\n\n\n@pytest.fixture(scope="session")\ndef asker():\n    return None\n\n\n@pytest.fixture\ndef service(asker):\n    s = Service(asker)\n    yield s\n    s.close()\n',
      },
    ],
    [
      'gets the answer from a fixture',
      '@pytest.fixture(scope="module")\ndef answer():\n    return run("q")\n\n\ndef test_a(answer):\n    assert answer == "a"\n',
    ],
    [
      'gets a function that makes the object',
      '@pytest.fixture\ndef make():\n    def _make(model):\n        return Asker(model)\n\n    return _make\n\n\ndef test_a(make):\n    assert make("m").ask("q")\n',
    ],
    [
      'names its fixture in a mark',
      '@pytest.fixture\ndef warm():\n    run("q")\n\n\n@pytest.mark.usefixtures("warm")\ndef test_a():\n    assert os.path.exists("a.txt")\n',
    ],
    [
      'calls a helper in a loop',
      'def check(q):\n    answer = run(q)\n    assert answer\n\n\ndef test_a():\n    for q in ["a", "b"]:\n        check(q)\n',
    ],
    [
      'calls a helper of another file',
      'from tests import helpers\n\n\ndef test_a():\n    assert helpers.answer("q")\n',
      {
        'tests/__init__.py': '',
        'tests/helpers.py':
          'from app.service import run\n\n\ndef answer(q):\n    return run(q).strip()\n',
      },
    ],
    [
      'is async',
      '@pytest.mark.asyncio\nasync def test_a():\n    answer = await arun("q")\n    assert answer\n',
    ],
    [
      'awaits several calls',
      '@pytest.mark.asyncio\nasync def test_a():\n    answers = await asyncio.gather(*[arun(q) for q in ("a", "b")])\n    assert len(answers) == 2\n',
    ],
    [
      'starts the loop itself',
      'def test_a():\n    async def go():\n        return await arun("q")\n\n    assert asyncio.run(go())\n',
    ],
    [
      'asks a FastAPI app for the route',
      'from fastapi.testclient import TestClient\n\nfrom app.web import app\n\nclient = TestClient(app)\n\n\ndef test_a():\n    response = client.post("/v1/ask?q=hi", json={})\n    assert response.status_code == 200\n',
    ],
    [
      'asks for a route with a value in it',
      'from fastapi.testclient import TestClient\n\nfrom app.web import app\n\n\n@pytest.fixture\ndef client():\n    with TestClient(app) as c:\n        yield c\n\n\n@pytest.mark.parametrize("item_id", [1, 2])\ndef test_a(client, item_id):\n    assert client.get(f"/v1/items/{item_id}/answer").json()\n',
    ],
    [
      'asks for a route by another client',
      'from httpx import ASGITransport, AsyncClient\n\nfrom app.web import app\n\nURL = "/v1/ask"\n\n\n@pytest.mark.asyncio\nasync def test_a():\n    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:\n        response = await c.post(URL)\n    assert response.status_code == 200\n',
    ],
    [
      'asks a Flask app for the route',
      'from app.site import create_app\n\n\n@pytest.fixture\ndef client():\n    app = create_app()\n    app.config["TESTING"] = True\n    return app.test_client()\n\n\ndef test_a(client):\n    assert client.post("/api/ask/hi").status_code == 200\n',
    ],
    [
      'calls the function of a route',
      'from app.web import post_ask\n\n\ndef test_a():\n    assert post_ask("q", Asker())\n',
    ],
    [
      'gives a command to a runner',
      'from click.testing import CliRunner\n\nfrom app.cli import cli\n\n\ndef test_a():\n    result = CliRunner().invoke(cli, ["answer", "hi"])\n    assert result.exit_code == 0\n',
    ],
    [
      'gives a runner the only command',
      'from click.testing import CliRunner\n\nfrom app.cli import main\n\n\ndef test_a():\n    assert CliRunner().invoke(main).exit_code == 0\n',
    ],
    [
      'waits for an error',
      'def test_a():\n    with pytest.raises(ValueError):\n        run("q")\n',
    ],
    [
      'waits for an error in unittest',
      'class AskCase(unittest.TestCase):\n    def test_a(self):\n        with self.assertRaises(ValueError) as caught:\n            run("q")\n        self.assertIn("", str(caught.exception))\n\n    def test_b(self):\n        self.assertRaises(ValueError, run, "q")\n',
    ],
    [
      'has a fake model',
      '@patch("app.ask.client")\ndef test_a(client):\n    client.responses.create.return_value = Mock(output_text="a")\n    assert run("q") == "a"\n',
    ],
    [
      'sets the environment first',
      'def test_a(monkeypatch, tmp_path):\n    monkeypatch.setenv("OPENAI_API_KEY", "x")\n    monkeypatch.chdir(tmp_path)\n    assert run("q")\n',
    ],
    [
      'cleans up behind it',
      'def test_a():\n    path = "a.txt"\n    try:\n        answer = run("q")\n        assert answer\n    finally:\n        if os.path.exists(path):\n            os.remove(path)\n',
    ],
    [
      'uses a whole module',
      'def test_a():\n    assert service.run("q")\n    assert asking.shout("q")\n',
    ],
    [
      'names the module in full',
      'import app.service\n\n\ndef test_a():\n    assert app.service.run("q")\n',
    ],
    [
      'finds it in a table',
      '@pytest.mark.parametrize("name", ["run"])\ndef test_a(name):\n    assert RUNNERS[name]("q")\n',
    ],
    [
      'gives it to a pool',
      'def test_a():\n    with ThreadPoolExecutor() as pool:\n        assert list(pool.map(run, ["a", "b"]))\n',
    ],
    ['reads a property', 'def test_a():\n    assert Asker().answer == "a"\n'],
    [
      'ends early behind the call',
      'def test_a():\n    answer = run("q")\n    if not answer:\n        return\n    assert answer.isupper()\n',
    ],
    [
      'leaves a loop that stands before the call',
      'def test_a():\n    for name in os.listdir("."):\n        if name == "a":\n            break\n    assert run(name)\n',
    ],
    [
      'calls it on every branch',
      '@pytest.mark.parametrize("q", ["", "a"])\ndef test_a(q):\n    if q:\n        assert run(q)\n    else:\n        with pytest.raises(ValueError):\n            run(q)\n',
    ],
    [
      'sets up a stand-in for something else',
      'def test_a():\n    log = Mock()\n    log.run = None\n    log.ask.return_value = None\n    assert run("q")\n',
    ],
    [
      'is next to one that does not',
      'def test_a():\n    assert shout("q") == "Q"\n\n\ndef test_b():\n    assert run("q")\n',
    ],
  ])('is a proof: it %s', async (_, text, more = {}) => {
    expect(await gate({ [TEST]: HEAD + text, ...more })).toBe('present');
  });

  it.each<[string, string, Files?]>([
    ['it only imports the code', 'def test_a():\n    assert 1 + 1 == 2\n'],
    [
      'it waits for the error of an empty value',
      'def test_a():\n    with pytest.raises(ValueError):\n        run("")\n',
    ],
    [
      'it waits for the error of an empty value in unittest',
      'class AskCase(unittest.TestCase):\n    def test_a(self):\n        self.assertRaises(ValueError, run, "")\n',
    ],
    [
      'it calls another function of the file',
      'def test_a():\n    assert shout("q") == "Q"\n    assert title("q") == "Q"\n',
    ],
    [
      'it calls another method',
      'def test_a():\n    assert Asker("m").label() == "M"\n',
    ],
    [
      'it only makes the object',
      'def test_a():\n    s = Service()\n    s.close()\n    assert s.asker.model\n',
    ],
    [
      'it only looks at the function',
      'def test_a():\n    assert callable(run)\n    assert run\n    assert RUNNERS["run"] is run\n    assert Asker.ask.__name__ == "ask"\n',
    ],
    [
      'it only names the class in a type',
      'class Fake:\n    def ask(self, q):\n        return "a"\n\n\ndef test_a():\n    fake: Asker = Fake()\n    assert isinstance(fake, Asker) or describe(fake) == "a"\n    assert fake.ask("q")\n',
    ],
    [
      'it gives a stand-in',
      'def test_a():\n    asker = Mock(spec=Asker)\n    asker.ask.return_value = "a"\n    assert describe(asker) == "a"\n',
    ],
    [
      'its own class replaces the method',
      'class Fake(Asker):\n    def ask(self, q):\n        return "a"\n\n\ndef test_a():\n    assert describe(Fake()) == "a"\n',
    ],
    [
      'the name is a variable of its own',
      'def test_a():\n    run = Mock(return_value="a")\n    assert run("q") == "a"\n',
    ],
    [
      'the name is a parameter',
      'def check(run):\n    assert run("q")\n\n\ndef test_a():\n    check(Mock(return_value="a"))\n',
    ],
    [
      'the name is another fixture',
      '@pytest.fixture\ndef run():\n    return Mock(return_value="a")\n\n\ndef test_a(run):\n    assert run("q") == "a"\n',
    ],
    [
      'no test calls the helper',
      'def check():\n    assert run("q")\n\n\ndef test_a():\n    assert shout("q")\n',
    ],
    [
      'no test takes the fixture',
      '@pytest.fixture\ndef answer():\n    return run("q")\n\n\ndef test_a():\n    assert shout("q")\n',
    ],
    [
      'nothing calls the function inside the test',
      'def test_a():\n    def go():\n        run("q")\n\n    assert shout("q")\n',
    ],
    [
      'it asks for another route',
      'from fastapi.testclient import TestClient\n\nfrom app.web import app\n\nclient = TestClient(app)\n\n\ndef test_a():\n    assert client.get("/health").status_code == 200\n    assert client.get("/v1/ask").status_code == 405\n',
    ],
    [
      'it gives another command to the runner',
      'from click.testing import CliRunner\n\nfrom app.cli import cli\n\n\ndef test_a():\n    assert CliRunner().invoke(cli, ["show-version"]).output == "1"\n',
    ],
    ['a return above it', 'def test_a():\n    return\n    assert run("q")\n'],
    [
      'a return under a condition above it',
      'def test_a():\n    key = os.getenv("KEY")\n    if not key:\n        return\n    assert run("q")\n',
    ],
    [
      'a return in one line',
      'def test_a():\n    if not os.getenv("KEY"): return\n    assert run("q")\n',
    ],
    [
      'a raise above it',
      'def test_a():\n    if not os.getenv("KEY"):\n        raise unittest.TestCase.failureException("no key")\n    assert run("q")\n',
    ],
    [
      'an exit above it',
      'def test_a():\n    if not os.getenv("KEY"):\n        sys.exit(0)\n    assert run("q")\n',
    ],
    [
      'a return in a block above it',
      'def test_a():\n    with open("cases.txt") as f:\n        for line in f:\n            if not line:\n                return\n    assert run("q")\n',
    ],
    [
      'a condition around it',
      'def test_a():\n    if os.getenv("KEY"):\n        assert run("q")\n',
    ],
    [
      'only one of the branches',
      'def test_a():\n    if os.getenv("KEY"):\n        assert run("q")\n    else:\n        assert shout("q")\n',
    ],
    [
      'an error around it',
      'def test_a():\n    try:\n        os.remove("a.txt")\n    except FileNotFoundError:\n        run("q")\n',
    ],
    ['an and before it', 'def test_a():\n    os.getenv("KEY") and run("q")\n'],
    [
      'an if behind it',
      'def test_a():\n    answer = run("q") if os.getenv("KEY") else "a"\n    assert answer\n',
    ],
    [
      'a loop that may go on before it',
      'def test_a():\n    for q in ("a", "b"):\n        if not os.path.exists(q):\n            continue\n        assert run(q)\n',
    ],
    [
      'an error that another line may give before it',
      'def test_a():\n    with pytest.raises(ValueError):\n        int("q")\n        run("q")\n',
    ],
    [
      'a helper that may end before it',
      'def check(q):\n    if not os.path.exists(q):\n        return\n    assert run(q)\n\n\ndef test_a():\n    check("q")\n',
    ],
    [
      'a fixture that may end before it',
      '@pytest.fixture\ndef service():\n    if not os.getenv("KEY"):\n        return None\n    return Service()\n\n\ndef test_a(service):\n    assert service is None or service.go("q")\n',
    ],
    [
      'a hook calls something with the name of the method',
      'def test_a():\n    assert Service().asker.model\n',
      {
        'tests/conftest.py':
          'def pytest_runtest_setup(item):\n    item.session.go(item)\n',
      },
    ],
    [
      'it calls a function of a library with the name of the method',
      'from app.jobs import Job\n\n\ndef test_a():\n    assert Job("q").q\n    assert asyncio.run(asyncio.sleep(0)) is None\n',
      JOBS,
    ],
    [
      'it calls a method of another class with the same name',
      'from app.jobs import Job, Note\n\n\ndef test_a():\n    assert Job("q").q\n    assert Note.make("q").text\n',
      JOBS,
    ],
    [
      'it reads a value with the name of the method',
      'from app.jobs import Job, Note\n\n\ndef test_a():\n    assert Job("q").q\n    assert Note("q").show() == "Q"\n',
      JOBS,
    ],
  ])('is no proof when %s', async (_, text, more = {}) => {
    expect(await gate({ [TEST]: HEAD + text, ...more })).toBe(
      `unknown ${TEST}`
    );
  });
});

it('counts only the call that the test comes to, not the one beside it', async () => {
  const call = (name: string) =>
    `def ${name}(q):\n    res = client.responses.create(model="gpt-6.2-sol", input=q)\n    open("a.txt", "w").write(res.output_text)\n    return res.output_text\n`;
  const { touchpoints } = await graphOf({
    ...REPO,
    [FILE]: `from openai import OpenAI\n\nclient = OpenAI()\n${call('ask')}${call('sum_up')}`,
    'app/service.py':
      'from app.ask import ask\n\n\ndef run(q):\n    return ask(q)\n',
    [TEST]:
      'from app.service import run\n\n\ndef test_a():\n    assert run("q")\n',
  });
  expect(
    touchpoints
      .filter((t) => t.file === FILE)
      .map((t) => [t.line, t.present.includes('CL-GATE')])
  ).toEqual([
    [5, true],
    [9, false],
  ]);
});

it('counts a call that a file makes when it is loaded', async () => {
  const files = (use: string) => ({
    [FILE]:
      'from openai import OpenAI\n\nANSWER = OpenAI().responses.create(model="gpt-6.2-sol", input="q")\nopen("a.txt", "w").write(ANSWER.output_text)\n',
    'app/service.py': 'from app.ask import ANSWER\n',
    [TEST]: `${use}\n\n\ndef test_a():\n    assert 1\n`,
  });
  expect(await gate(files('from app import service'))).toBe('present');
  expect(await gate(files('if KEY:\n    from app import service'))).toBe(
    `unknown ${TEST}`
  );
});

it('counts an address only when the test comes to its use', async () => {
  const files = (test: string) => ({
    [FILE]:
      'import requests\n\nURL = "https://api.openai.com/v1/responses"\n\n\ndef ask(q):\n    res = requests.post(f"{URL}?a=1", json={"model": "gpt-6.2-sol", "input": q})\n    open("a.txt", "w").write(res.text)\n\n\ndef shout(q):\n    return q.upper()\n',
    [TEST]: `from app.ask import ask, shout\n\n\ndef test_a():\n    ${test}\n`,
  });
  expect(await gate(files('ask("q")'))).toBe('present');
  expect(await gate(files('shout("q")'))).toBe(`unknown ${TEST}`);
});

describe('a Python eval', () => {
  const evalState = (file: string, text: string) =>
    stateOf({ ...REPO, [file]: HEAD + text }, FILE, 'CL-EVAL');
  const MAIN = '\n\nif __name__ == "__main__":\n    ';
  it.each<[string, string]>([
    [
      'reads its cases first',
      'def main():\n    cases = open("cases.jsonl").read().splitlines()\n    if len(cases) < 3:\n        sys.exit("too few cases")\n    if not os.getenv("KEY"):\n        raise SystemExit("no key")\n    for q in cases:\n        assert run(q) == "a"\n' +
        `${MAIN}main()\n`,
    ],
    [
      'ends with the result of its run',
      `def main():\n    return 0 if run("q") == "a" else 1\n${MAIN}sys.exit(main())\n`,
    ],
    [
      'starts a loop',
      `async def main():\n    assert await arun("q") == "a"\n${MAIN}asyncio.run(main())\n`,
    ],
    [
      'gives the function to a library',
      'from braintrust import Eval\n\nEval("asks", data=lambda: [{"input": "q"}], task=lambda q: run(q), scores=[])\n',
    ],
  ])('is a proof when it %s', async (_, text) => {
    expect(await evalState('evals/answers.py', text)).toBe('present');
  });
  it.each<[string, string, string]>([
    [
      'only imports the code',
      'evals/answers.py',
      `def main():\n    print(title("q"))\n${MAIN}main()\n`,
    ],
    [
      'may end without a word',
      'evals/answers.py',
      `def main():\n    if not os.getenv("KEY"):\n        return\n    assert run("q") == "a"\n${MAIN}main()\n`,
    ],
    [
      'may end as if all was well',
      'evals/answers.py',
      `def main():\n    if not os.getenv("KEY"):\n        sys.exit(0)\n    assert run("q") == "a"\n${MAIN}main()\n`,
    ],
    [
      'asks only when it is told to',
      'evals/answers.py',
      `def main():\n    if "--live" in sys.argv:\n        assert run("q") == "a"\n${MAIN}main()\n`,
    ],
    [
      'is a test that may leave before the call',
      'evals/test_answers.py',
      'def test_a():\n    if not os.getenv("KEY"):\n        pytest.skip("no key")\n    assert run("q") == "a"\n',
    ],
    [
      'is a test whose fixture may leave before the call',
      'evals/test_answers.py',
      '@pytest.fixture\ndef key():\n    if not os.getenv("KEY"):\n        pytest.skip("no key")\n\n\ndef test_a(key):\n    assert run("q") == "a"\n',
    ],
  ])('is no proof when it %s', async (_, file, text) => {
    expect(await evalState(file, text)).toBe(`unknown ${file}`);
  });
});

/** The processor time for the proofs of a test file. */
const timeFor = (text: string, product: string) =>
  timeOf(() =>
    pythonTests({
      texts: Object.entries({ [FILE]: product, [TEST]: text }).map(
        ([file, content]) => ({ file, text: content })
      ),
      unread: [],
      projects: [''],
      calls: [{ file: FILE, line: 11 }],
    })
  );
/** One megabyte of the same text. */
const big = (text: string) => text.repeat(1_000_000 / text.length);
const USE = 'from app.ask import ask\n\n\ndef test_a():\n';

it.each<[string, string, string?]>([
  ['words in one line', `${USE}    x = [${big('ask, ')}]\n`],
  ['conditions in one line', `${USE}    x = [${big('ask or a, ')}]\n`],
  ['calls inside each other', `${USE}    ${big('ask(')}\n`],
  ['texts with code in them', `${USE}    x = [${big('f"{ask(q)}", ')}]\n`],
  ['blocks', `${USE}${big('    if a:\n        ask("q")\n')}`],
  [
    'blocks inside each other',
    USE +
      Array.from(
        { length: 1_300 },
        (_, i) => `${' '.repeat(i + 4)}for a in b:\n`
      ).join(''),
  ],
  ['tests', big('def test_a():\n    ask("q")\n').replace(/^/, USE)],
  [
    'tests that lead to the same code',
    `from app.ask import f0\n${Array.from({ length: 10_000 }, (_, i) => `def test_a${i}():\n    f0()\n`).join('')}`,
    `${REPO[FILE]}${Array.from({ length: 10_000 }, (_, i) => `def f${i}():\n    f${i + 1}()\n`).join('')}`,
  ],
  [
    'classes that have the same method',
    `from app.ask import *\n${Array.from({ length: 5_000 }, (_, i) => `def test_a${i}():\n    C${i}().a()\n`).join('')}`,
    `${REPO[FILE]}${Array.from({ length: 5_000 }, (_, i) => `class C${i}:\n    def a(self):\n        C${i + 1}().a()\n`).join('')}`,
  ],
  [
    'names that lead in a circle',
    `from app.ask import a0\n${USE}    a0()\n`,
    `${REPO[FILE]}${Array.from({ length: 20_000 }, (_, i) => `a${i} = a${(i + 1) % 20_000}\n`).join('')}`,
  ],
])('stays fast on many %s', (_, text, product = REPO[FILE]) => {
  expect(timeFor(text, product)).toBeLessThan(16_000);
});

const ASKED = 'from app.ask import ask\n\nfor q in ["a"]:\n';
it.each<[string, string]>([
  ['answers in one line', `${ASKED}    a = ask(q)\n    print(${big('a, ')})\n`],
  ['lines with it', `${ASKED}    a = ask(q)\n${big('    print(a)\n')}`],
  ['calls around it', `${ASKED}    a = ask(q)\n    ${big('print(')}a\n`],
  [
    'names that each hold the next one',
    `${ASKED}${Array.from({ length: 40_000 }, (_, i) => `    a${i} = a${i + 1}\n`).join('')}    a40000 = ask(q)\n`,
  ],
  [
    'helpers that each give it to the next one',
    `${Array.from({ length: 10_000 }, (_, i) => `def f${i}(a):\n    f${i + 1}(a)\n`).join('')}${ASKED}    f0(ask(q))\n`,
  ],
  [
    'files that it writes',
    `${ASKED}    a = ask(q)\n${Array.from({ length: 10_000 }, (_, i) => `    f${i} = open(f${i + 1})\n    f${i}.write(a)\n`).join('')}`,
  ],
  [
    'files with one name',
    `${ASKED}    a = ask(q)\n${big('    f = open(f)\n    f.write(a)\n')}`,
  ],
  [
    'questions for an answer',
    `${ASKED}    a = ask(q)\n${big('    if not a:\n        continue\n')}`,
  ],
  [
    'signs in one word',
    `${ASKED}    a = ask(q)\n    ${'b'.repeat(200_000)}\n    f = open("a")\n    f.write(a)\n`,
  ],
])('stays fast on an eval with many %s', (_, text) => {
  const files = { 'evals/run.py': text, [FILE]: REPO[FILE] };
  const time = timeOf(() =>
    pythonTests({
      texts: Object.entries(files).map(([file, text]) => ({ file, text })),
      unread: [],
      projects: [''],
      calls: [{ file: FILE, line: 11 }],
    }).proves('evals/run.py', { isEval: true })({ file: FILE, line: 11 })
  );
  expect(time).toBeLessThan(20_000);
});

const TAKES = `${REPO[FILE]}

def reply(q, ask=None):
    ask = ask or Asker().ask
    return ask(q)
`;
const TESTS = 'from app.ask import *\n\n\ndef test_a():\n';
it.each<[string, string, string?]>([
  ['calls in calls', `${TESTS}    ${big('reply(')}\n`],
  ['arguments', `${TESTS}    reply(${big('a, ')})\n`],
  ['arguments of its own', `${TESTS}${big('    reply("q", ask=a)\n')}`],
  [
    'classes with such a method',
    `${big('class A:\n    def ask(self):\n        pass\n')}${TESTS}    reply(A())\n`,
  ],
  [
    'classes inside each other',
    `${Array.from({ length: 1_300 }, (_, i) => `${' '.repeat(i)}class A:\n`).join('')}${' '.repeat(1_300)}def ask(self): pass\n${TESTS}    reply(A())\n`,
  ],
  [
    'parameters',
    `${TESTS}    many(1)\n`,
    `${TAKES}\ndef many(${Array.from({ length: 10_000 }, (_, i) => `a${i}=None`).join(', ')}):\n${big('    b = a1 or c\n')}`,
  ],
  [
    'questions for a parameter',
    `${TESTS}    many(1)\n`,
    `${TAKES}\ndef many(a=None):\n${big('    if a is None:\n        b = c\n')}`,
  ],
  [
    'functions that hand it on',
    `${TESTS}    f0(1)\n`,
    `${TAKES}${Array.from({ length: 10_000 }, (_, i) => `\ndef f${i}(a):\n    f${i + 1}(a)\n`).join('')}`,
  ],
])('stays fast on many %s where a stand-in may be', (_, text, more = TAKES) => {
  const files = { [TEST]: `${text}    Asker().ask("q")\n`, [FILE]: more };
  const time = timeOf(() =>
    pythonTests({
      texts: Object.entries(files).map(([file, text]) => ({ file, text })),
      unread: [],
      projects: [''],
      calls: [{ file: FILE, line: 11 }],
    }).proves(TEST)({ file: FILE, line: 11 })
  );

  expect(time).toBeLessThan(20_000);
});

const EMPTY = 'from app.ask import *\n\n\ndef test_a():\n';
const GUARD = `${REPO[FILE]}
def reply(q, style=None):
`;
it.each<[string, string, string]>([
  [
    'questions for a value',
    `${EMPTY}    reply("")\n`,
    `${GUARD}${big('    if a or q is None:\n        return a\n')}    return ask(q)\n`,
  ],
  [
    'questions in one line',
    `${EMPTY}    reply("")\n`,
    `${GUARD}    if ${big('q is None or ')}q:\n        return q\n    return ask(q)\n`,
  ],
  [
    'choices in one line',
    `${EMPTY}    reply("")\n`,
    `${GUARD}    return [${big('ask(q) if a else ')}q]\n`,
  ],
  [
    'lines with a choice',
    `${EMPTY}    reply("")\n`,
    `${GUARD}${big(`    a = [${'ask(q) if q else '.repeat(40)}q]\n`)}`,
  ],
  [
    'parameters',
    `${EMPTY}    many("")\n`,
    `${REPO[FILE]}\ndef many(${Array.from({ length: 10_000 }, (_, i) => `a${i}=None`).join(', ')}):\n${big('    if b:\n        c = d\n')}    return ask(a0)\n`,
  ],
  [
    'functions that hand it on',
    `${EMPTY}    f0("")\n`,
    `${REPO[FILE]}${Array.from({ length: 10_000 }, (_, i) => `\ndef f${i}(a):\n    if a:\n        f${i + 1}(a)\n        f${i + 2}(a.strip())\n`).join('')}`,
  ],
  [
    'calls with other values',
    `${EMPTY}${Array.from({ length: 5_000 }, (_, i) => `    many(${Array.from({ length: 13 }, (_, n) => ((i >> n) & 1 ? '""' : 'None')).join(', ')})\n`).join('')}`,
    `${REPO[FILE]}\ndef many(${Array.from({ length: 13 }, (_, i) => `a${i}`).join(', ')}):\n${'    if b:\n        c = d\n'.repeat(5_000)}    return ask(a0)\n`,
  ],
  [
    'cases',
    `import pytest\n${EMPTY.replace('def test_a()', `@pytest.mark.parametrize("q", [${big('"", ')}])\ndef test_a(q)`)}    reply(q)\n`,
    `${GUARD}    if not q:\n        return q\n    return ask(q)\n`,
  ],
  [
    'names that each hold the next one',
    `${EMPTY}${Array.from({ length: 20_000 }, (_, i) => `    a${i} = a${i + 1}\n`).join('')}    reply(a0)\n`,
    `${GUARD}    if not q:\n        return q\n    return ask(q)\n`,
  ],
  [
    'texts of another size',
    `${EMPTY}${Array.from({ length: 1_000 }, (_, i) => `    reply("${'x'.repeat(i + 1)}")\n`).join('')}`,
    `${GUARD}${'    if len(q) < MIN:\n        return q\n'.repeat(5_000)}    return ask(q)\nMIN = 9_000\n`,
  ],
  [
    'loops over nothing',
    `${EMPTY}${big('    for a in []:\n        reply(a)\n')}`,
    `${GUARD}    return ask(q)\n`,
  ],
  [
    'lists in one line',
    `${EMPTY}    a = 1\n    for ${big('a[')}\n`,
    `${GUARD}    return ask(q)\n`,
  ],
  [
    'lists that are filled',
    `${EMPTY}    a = []\n${big('    a.append(a)\n    a[0] = reply(a)\n')}`,
    `${GUARD}    a = []\n${big('    fill(a)\n    a.append(q)\n')}    return ask(q)\n`,
  ],
  [
    'requests that send nothing',
    `${EMPTY}${big('    a.post("/a", json={"a": ""})\n')}`,
    `${REPO[FILE]}${Array.from({ length: 2_000 }, (_, i) => `\n@app.post("/b${i}")\ndef f${i}(a):\n    ask(a)\n`).join('')}`,
  ],
  [
    'values that are nothing in one request',
    `${EMPTY}    a.post("/a", json={${Array.from({ length: 40_000 }, (_, i) => `"a${i}": "", `).join('')}})\n`,
    `${REPO[FILE]}\n@app.post("/a")\ndef a(a):\n    ask(a)\n`,
  ],
  [
    'questions inside each other',
    `${EMPTY}    reply("")\n`,
    `${GUARD}${Array.from({ length: 1_300 }, (_, i) => `${' '.repeat(i + 4)}if a:\n`).join('')}${' '.repeat(1_304)}return ask(q)\n`,
  ],
  [
    'tests with one long helper',
    `from app.ask import *\n\n\ndef run():\n${'    a = "b"\n'.repeat(5_000)}    reply("q")\n\n${Array.from({ length: 5_000 }, (_, i) => `\ndef test_a${i}():\n    run()\n`).join('')}\n\ndef test_b():\n    run()\n`,
    `${GUARD}    if os.getenv("OFF"):\n        return q\n    return ask(q)\n`,
  ],
  [
    'functions that ask each other for a setting',
    `${EMPTY}    reply("q")\n`,
    `${REPO[FILE]}\n${Array.from({ length: 20_000 }, (_, i) => `def g${i}():\n    if not g${i + 1}():\n        return None\n    return os.getenv("A${i}")\n`).join('')}\ndef reply(q):\n    if g0():\n        return "a"\n    return ask(q)\n`,
  ],
  [
    'settings',
    `${EMPTY}${big('    a = "SOME"\n')}    reply("q")\n`,
    `${GUARD}${big('    if os.getenv("OFF"):\n        return q\n')}    return ask(q)\n`,
  ],
])('stays fast on many %s where a value may be empty', (_, text, product) => {
  const files = { [TEST]: `${text}    Asker().ask("q")\n`, [FILE]: product };
  const time = timeOf(() =>
    pythonTests({
      texts: Object.entries(files).map(([file, text]) => ({ file, text })),
      unread: [],
      projects: [''],
      calls: [{ file: FILE, line: 11 }],
    }).proves(TEST)({ file: FILE, line: 11 })
  );
  expect(time).toBeLessThan(20_000);
});

const MANY = 4_000;
type Each = (text: (i: number) => string) => string;
type Text = (each: Each) => string;
it.each<[string, string, Text, number | null, ((i: number) => string)?]>([
  [
    'an eval that only prints',
    'evals/run.py',
    (each) => each((i) => `print(f${i}("q"))\n`),
    0,
  ],
  [
    'an eval that is too long to follow',
    'evals/run.py',
    (each) => each((i) => `assert f${i}("q") == "a"\n`),
    null,
  ],
  [
    'one test',
    TEST,
    (each) => `def test_a():\n${each((i) => `    assert f${i}("q") == "a"\n`)}`,
    MANY,
  ],
  [
    'one test that asks its stand-in',
    TEST,
    (each) =>
      `from unittest.mock import patch\n\n\n@patch("app.ask.client")\ndef test_a(fake):\n${each((i) => `    f${i}("q")\n    fake.assert_called()\n`)}`,
    MANY,
  ],
  [
    'one test with settings',
    TEST,
    (each) =>
      `def test_a(monkeypatch):\n${each((i) => `    monkeypatch.setenv("K${i}", "")\n    assert f${i}("q") == "b${i}"\n`)}`,
    MANY,
    (i) => `    if os.getenv("K${i}"):\n        return q\n`,
  ],
])(
  'stays fast on many AI calls in %s',
  (_, file, text, want, guard = () => '') => {
    const proven = new Map<number, number>();
    const growth = growthOf(MANY / 4, (many) => {
      const each: Each = (line) =>
        Array.from({ length: many }, (_, i) => line(i)).join('');
      const product = `from openai import OpenAI\n\nclient = OpenAI()\n${each((i) => `\ndef f${i}(q):\n${guard(i)}    return client.responses.create(input=q)\n`)}`;
      const calls = product
        .split('\n')
        .flatMap((line, i) =>
          line.includes('.create(')
            ? [{ file: FILE, line: i + 1, callee: 'responses.create' }]
            : []
        );
      const proves = pythonTests({
        texts: [
          { file: FILE, text: product },
          { file, text: `from app.ask import *\n\n\n${text(each)}` },
        ],
        unread: [],
        projects: [''],
        calls,
      }).proves(file, { isEval: file !== TEST });
      proven.set(many, calls.filter(proves).length);
    });
    if (want !== null) expect(proven.get(MANY)).toBe(want);
    expect(growth).toBeLessThan(MAX_GROWTH);
  }
);
