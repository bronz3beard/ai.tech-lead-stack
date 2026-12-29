/**
 * Evals that only look whether there is an answer, in Python.
 *
 * @jest-environment node
 */
import { ONLY_THERE } from '../note';
import { pythonTests } from '../python-tests';
import type { Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

const FILE = 'svc/core.py';
const EVAL = 'evals/run.py';
const APP: Files = {
  'pyproject.toml':
    '[project]\nname = "svc"\ndependencies = ["openai", "pytest"]\n',
  'svc/__init__.py': '',
  [FILE]: `from openai import OpenAI
client = OpenAI()
def ask(q):
    return client.responses.create(model="gpt-5.5", input=q)
`,
};
const says = (text: string, files: Files = {}) =>
  stateOf(
    {
      ...APP,
      [EVAL]: `import sys\nfrom svc.core import ask\n${text}\n`,
      ...files,
    },
    FILE,
    'CL-EVAL'
  );
const WEAK = `unknown ${EVAL}: ${ONLY_THERE}`;
const A = 'a = ask("q")\n';
const ALL = 'answers = [ask(q) for q in ["a", "b"]]\n';
const ROWS =
  'rows = []\nfor q in ["a", "b"]:\n    a = ask(q)\n    rows.append({"q": q, "a": a, "ok": len(a) > 0})\n';

describe('an eval that only looks whether there is an answer', () => {
  it.each([
    ['assert ask("q")'],
    ['assert ask("q").output_text, "no answer"'],
    [`${A}assert a, f"no answer: {a}"`],
    [`${A}assert a is not None`],
    [`${A}assert a.output_text != ""`],
    [`${A}assert "" != a`],
    [`${A}assert a.strip()`],
    [`${A}assert not a.isspace()`],
    [`${A}assert a not in (None, "")`],
    [`${A}if a in ["", None]: sys.exit(1)`],
    [`${A}assert a.choices[0].message.content.strip().lower() != ''`],
    [`${A}assert a["choices"][0]["message"]["content"]`],
    [`${A}assert (a or "") != ""`],
    [`${A}assert len(a) > 0`],
    [`${A}assert len(a.strip()) >= 1`],
    [`${A}assert 0 < len(a)`],
    [`${A}assert len(a)`],
    [`${A}assert bool(a)`],
    [`${A}assert isinstance(a, str)`],
    [`${A}assert isinstance(a, str) and len(a.strip()) > 0`],
    [`${A}assert a is not None and a != ""`],
    [`${A}assert type(a) is str`],
    [`${A}if not a: raise SystemExit("no answer")`],
    [`${A}if not a:\n    print("none")\n    sys.exit(1)`],
    [
      `${A}if a is None or a.strip() == "":\n    raise ValueError(f"none: {a}")`,
    ],
    [`${A}if len(a) == 0:\n    sys.exit(1)`],
    [`${A}sys.exit(0 if a else 1)`],
    [`${A}passed = bool(a)\nassert passed`],
    [`${A}n = len(a)\nif n < 1:\n    sys.exit(1)`],
    [`text = ask("q").output_text\nif not text.strip(): sys.exit("none")`],
    ['if not (a := ask("q")):\n    sys.exit(1)'],
    [
      'passed = 0\nfor q in ["a", "b"]:\n    if ask(q):\n        passed += 1\nassert passed / 2 >= 0.8',
    ],
    [
      'passed = 0\nfor q in ["a", "b"]:\n    passed += 1 if ask(q).output_text else 0\nassert passed == 2',
    ],
    [
      'scores = []\nfor q in ["a", "b"]:\n    a = ask(q)\n    scores.append(1.0 if a and a.strip() else 0.0)\nif sum(scores) / len(scores) < 0.8:\n    sys.exit(1)',
    ],
    [`${ALL}assert all(answers)`],
    [`${ALL}assert all(a for a in answers)`],
    [`${ALL}assert all(len(a) > 0 for a in answers)`],
    [`${ALL}assert not any(a is None for a in answers)`],
    [`${ALL}assert len(answers) == 2`],
    [`${ALL}assert sum(1 for a in answers if a) / len(answers) > 0.8`],
    [
      `${ALL}good = [a for a in answers if a.strip()]\nassert len(good) == len(answers)`,
    ],
    [`${ALL}for a in answers:\n    assert a`],
    ['answers = list(pool.map(ask, ["a"]))\nassert len(answers) == 1'],
    [
      'answers = {}\nfor q in ["a", "b"]:\n    answers[q] = ask(q)\nassert len(answers) == 2\nassert answers["a"]',
    ],
    [
      'rows = []\nfor q in ["a", "b"]:\n    row = {}\n    row["a"] = ask(q)\n    row["ok"] = bool(row["a"])\n    rows.append(row)\nassert all(r["ok"] for r in rows)',
    ],
    [`${ROWS}assert all(r["a"] for r in rows)`],
    [
      `${ROWS}failed = [r for r in rows if not r["ok"]]\nif failed:\n    sys.exit(1)`,
    ],
    ['import re\nassert re.search(r"\\S", ask("q"))'],
    [`import re\n${A}if not re.search(r".+", a): sys.exit(1)`],
    [`import re\n${A}assert re.compile(r"\\S").search(a)`],
    [`import re\nANY = re.compile(r"\\S+")\n${A}assert ANY.search(a)`],
    [
      `from hamcrest import assert_that, not_none\n${A}assert_that(a, not_none())`,
    ],
    [
      `from hamcrest import assert_that, is_, is_not, none\n${A}assert_that(a, is_not(none()))\nassert_that(a, is_(not_none()), "none")`,
    ],
    [
      `from hamcrest import assert_that, instance_of, not_\n${A}assert_that(a, instance_of(str))\nassert_that(a, not_(""))\nassert_that(a, is_not(empty()))`,
    ],
    [
      `from hamcrest import assert_that, greater_than\n${A}assert_that(len(a), greater_than(0))`,
    ],
    [
      `from assertpy import assert_that\n${A}assert_that(a).is_instance_of(str).is_not_empty()\nassert_that(len(a)).is_greater_than(0)`,
    ],
    [`from typing import cast\n${A}assert cast(str, a)`],
    [`${A}assert a > ""`],
    [`${A}assert "" < a`],
    [`${A}assert hasattr(a, "text")`],
    [`${A}assert getattr(a, "text", None)`],
    [`${A}if not hasattr(a, "output_text"): sys.exit(1)`],
    [
      `from pydantic import TypeAdapter\n${A}TypeAdapter(str).validate_python(a)`,
    ],
    [
      `from pydantic import TypeAdapter\n${A}assert TypeAdapter(str).validate_python(a)`,
    ],
    // Nothing depends on it, but it is all that is said of the answer.
    [`${A}score = 1 if a else 0\nprint(score)`],
    [`${A}print("PASS" if a.strip() else "FAIL")`],
    [`${ALL}print(sum(1 for a in answers if a))`],
    [
      'answers = []\nfor q in ["a", "b"]:\n    answers.append(ask(q))\nassert len(answers) == 2',
    ],
  ])('%s', async (text) => {
    expect(await says(text)).toBe(WEAK);
  });

  it.each([
    [
      'def is_there(a):\n    return a is not None and len(a) > 0\nassert is_there(ask("q"))',
    ],
    ['def check(a):\n    assert a, "none"\ncheck(ask("q"))'],
    [
      'def grade(a):\n    return {"ok": bool(a), "text": a}\nr = grade(ask("q"))\nassert r["ok"]',
    ],
    [
      'def grade(a) -> float:\n    if not a:\n        return 0.0\n    return 1.0\nassert grade(ask("q")) > 0.5',
    ],
    ['def one(q):\n    return ask(q).output_text\nassert one("q")'],
    ['def score(a):\n    return 1 if a else 0\nprint(score(ask("q")))'],
    [
      'def one(q):\n    a = ask(q)\n    return a, a is not None\na, ok = one("q")\nif not ok: sys.exit(1)',
    ],
    [
      'class There:\n    def __call__(self, output, expected=None):\n        return 1 if output else 0\nthere = There()\nprint(there(ask("q")))',
    ],
    [
      'class There:\n    def __init__(self, name):\n        self.name = name\n    def __call__(self, output):\n        return bool(output)\nassert There("there")(ask("q"))',
    ],
    [
      'from braintrust import Eval\nclass There:\n    def __call__(self, input, output, expected=None):\n        return 1 if output else 0\nEval("x", data=cases, task=ask, scores=[There()])',
    ],
    [
      'from dataclasses import dataclass\n@dataclass\nclass Row:\n    q: str\n    a: str\nrows = [Row(q="a", a=ask("a"))]\nassert all(r.a for r in rows)',
    ],
    [
      'from braintrust import Eval\ndef there(input, output, expected=None):\n    return 1 if output else 0\nEval("x", data=cases, task=ask, scores=[there])',
    ],
    [
      'from braintrust import Eval\nEval("x", data=cases, task=lambda q: ask(q), scores=[lambda input, output: len(output) > 0])',
    ],
  ])('through a function: %s', async (text) => {
    expect(await says(text)).toBe(WEAK);
  });

  it.each([
    [
      'import pytest\nfrom svc.core import ask\n@pytest.mark.parametrize("q", ["a", "b"])\ndef test_a(q):\n    assert ask(q) is not None\n',
    ],
    [
      'import unittest\nfrom svc.core import ask\nclass AskTest(unittest.TestCase):\n    def setUp(self):\n        self.a = ask("q")\n    def test_a(self):\n        self.assertTrue(self.a)\n        self.assertIsNotNone(self.a)\n        self.assertNotEqual(self.a, "")\n        self.assertIsInstance(self.a, str)\n        self.assertGreater(len(self.a), 0)\n',
    ],
    [
      'import pytest\nfrom svc.core import ask\n@pytest.fixture\ndef answer():\n    return ask("q")\ndef test_a(answer):\n    assert answer.strip()\n',
    ],
  ])('in a test: %s', async (text) => {
    const file = 'evals/test_ask.py';
    expect(await says('', { [EVAL]: '', [file]: text })).toBe(
      `unknown ${EVAL} ${file}: ${ONLY_THERE}`
    );
  });
});

describe('an eval that judges the answer', () => {
  it.each([
    ['assert ask("q") == "a"'],
    [`${A}assert a\nassert "Paris" in a`],
    [`${A}assert a and "Paris" in a`],
    [`${A}if not a or "Paris" not in a:\n    sys.exit(1)`],
    [`${A}assert len(a) < 280`],
    [`${A}assert len(a) > 20`],
    [`${A}n = len(a)\nassert n < 280`],
    [`${A}assert len(a.split()) <= 50`],
    [`${A}assert a.is_refund`],
    [`${A}assert a["is_refund"]`],
    [`${A}flag = a.is_refund\nassert flag`],
    [`${A}if not a.is_refund: sys.exit(1)`],
    [`${A}assert a.status == "open"`],
    [`${A}assert isinstance(a, Refund)`],
    [`${A}assert a is True`],
    [`${A}assert a.startswith("Dear")`],
    ['import re\nassert re.search(r"Par\\w+", ask("q"))'],
    // It is to say nothing.
    [`${A}assert not a`],
    [`${A}assert a is None`],
    [`${A}assert a.output_text == ""`],
    [`${A}assert len(a) == 0`],
    [`${A}if a is not None:\n    raise SystemExit("it has to say nothing")`],
    // It is known for which questions there is one.
    [`${A}assert bool(a) == want`],
    [`${A}assert (a is not None) == case["answered"]`],
    [`${A}found = a is not None\nassert found == want`],
    [`${ALL}assert all("a" in a for a in answers)`],
    [`${ALL}assert sum(a == w for a, w in zip(answers, wants)) > 1`],
    [`${ALL}assert answers == ["a", "b"]`],
    [`${ALL}good = [a for a in answers if a.is_refund]\nassert len(good) == 2`],
    [`${ROWS}assert all("a" in r["a"] for r in rows)`],
    ['def right(a):\n    return a == "Paris"\nassert right(ask("q"))'],
    [
      'from braintrust import Eval\nfrom autoevals import Factuality\nEval("x", data=cases, task=ask, scores=[Factuality])',
    ],
    [
      'class Right:\n    def __call__(self, output, expected=None):\n        return 1 if output == expected else 0\nright = Right()\nprint(right(ask("q"), "a"))',
    ],
    [
      'from braintrust import Eval\nclass Right:\n    def __init__(self, want):\n        self.want = want\n    def __call__(self, input, output, expected=None):\n        return 1 if self.want in output else 0\nEval("x", data=cases, task=ask, scores=[Right("a")])',
    ],
    [
      'from braintrust import Eval\nfrom autoevals import Factuality\ndef there(input, output):\n    return 1 if output else 0\nEval("x", data=cases, task=ask, scores=[there, Factuality])',
    ],
    [
      'from braintrust import Eval\ndef right(input, output, expected):\n    return 1 if output == expected else 0\nEval("x", data=cases, task=ask, scores=[right])',
    ],
    ['from judges import judge\nassert judge(ask("q"))'],
    [`${A}assert LABELS[a]`],
    [`import re\n${A}assert re.search(r".+", a).group(0) == "Paris"`],
    [
      `from assertpy import assert_that\n${A}assert_that(a).is_not_empty().contains("Paris")`,
    ],
    [
      `from hamcrest import assert_that, less_than\n${A}assert_that(len(a), less_than(280))`,
    ],
    [
      'from pydantic import TypeAdapter\nText = TypeAdapter(str)\na = Text.validate_python(ask("q"))\nassert a == "Paris"',
    ],
    [
      'class Clean:\n    def __call__(self, text):\n        return text.strip().lower()\nclean = Clean()\nassert clean(ask("q")) == "paris"',
    ],
    [
      'class Judge:\n    def __call__(self, output):\n        return ask(f"Is this right? {output}") == "yes"\njudge = Judge()\nassert judge(ask("q"))',
    ],
    [`${A}assert isinstance(a, dict)`],
    [`${A}assert not hasattr(a, "text")`],
    [`${A}assert getattr(a, "text", None) == "Paris"`],
    [`${A}assert getattr(a, "is_refund", False)`],
    [`${A}assert hasattr(a, "is_refund")`],
    [`${A}assert a > "b"`],
    [`${A}assert cast(str, a) == "Paris"`],
    [
      `from hamcrest import assert_that, contains_string\n${A}assert_that(a, contains_string("Paris"))`,
    ],
    [
      `from hamcrest import assert_that, all_of, not_none\n${A}assert_that(a, all_of(not_none(), has_length(5)))`,
    ],
    [`from hamcrest import assert_that, none\n${A}assert_that(a, none())`],
    [
      `from pydantic import TypeAdapter\n${A}assert TypeAdapter(Refund).validate_json(a)`,
    ],
    [`${A}assert a not in ("", "none")`],
    [`${A}assert LABELS.get(a.strip())`],
    [`import re\n${A}assert re.findall(r"\\d+", a)`],
    [`import re\n${A}assert len(re.findall(r"\\w+", a)) < 50`],
    [`${A}_, end = a.split("Answer:")\nassert end`],
    [`${ALL}assert len(set(answers)) == 1`],
    [
      'answers = {}\nfor q in ["a", "b"]:\n    answers[q] = ask(q)\nassert len(answers["a"]) < 280',
    ],
    [
      'def one(q):\n    a = ask(q)\n    return a, "Paris" in a\na, ok = one("q")\nassert ok',
    ],
  ])('%s', async (text) => {
    expect(await says(text)).toBe('present');
  });

  it.each([
    ['def ask(q) -> bool:\n    return client.responses.create(input=q).parsed'],
    [
      'def ask(q):\n    text = client.responses.create(input=q).output_text\n    return "yes" in text.lower()',
    ],
    [
      'def ask(q):\n    return client.responses.create(input=q).parsed.is_refund',
    ],
  ])('a function that gives a yes or no: %s', async (code) => {
    const app = `from openai import OpenAI\nclient = OpenAI()\n${code}\n`;
    expect(await says('assert ask("q")', { [FILE]: app })).toBe('present');
  });
});

it.each([
  [`${A}print(a if a else "none")`],
  [`${A}print(a or "none")`],
  [`${A}if a:\n    print(a)`],
  [`${ALL}print([a for a in answers if a])`],
])('an eval that only shows the answer that is there: %s', async (text) => {
  expect(await says(text)).toBe(
    `unknown ${EVAL}: it was not seen to ask the real model and judge its answers`
  );
});

describe('an eval that asks the app', () => {
  const app = `from fastapi import FastAPI
from openai import OpenAI
app = FastAPI()
client = OpenAI()
@app.post("/ask")
def ask(q: str):
    return {"answer": client.responses.create(model="gpt-5.5", input=q).output_text}
`;
  const saysOf = (text: string) =>
    says('', {
      [FILE]: app,
      [EVAL]: `from fastapi.testclient import TestClient\nfrom svc.core import app\nclient = TestClient(app)\nr = client.post("/ask", params={"q": "a"})\n${text}\n`,
    });
  it.each([
    ['assert r.status_code == 200\nassert r.json()["answer"]'],
    ['assert r.json()["answer"].strip() != ""'],
    ['a = r.json()["answer"]\nassert a is not None and len(a) > 0'],
  ])('only looks whether there is an answer: %s', async (text) => {
    expect(await saysOf(text)).toBe(WEAK);
  });
  it.each([
    ['assert "Paris" in r.json()["answer"]'],
    ['a = r.json()["answer"]\nassert a\nassert a == "Paris"'],
    ['assert r.json() == {"answer": "Paris"}'],
    ['assert r.json()["kind"] == "refund"'],
    // What is compared here was not followed.
    ['assert r.json()["answer"]\nassert last_answer() == "Paris"'],
  ])('judges it: %s', async (text) => {
    expect(await saysOf(text)).toBe('present');
  });
});

const MANY = 10_000;
const each = (text: (i: number) => string) =>
  Array.from({ length: MANY }, (_, i) => text(i)).join('');
it.each([
  ['calls around it', `x = ${'bool('.repeat(MANY)}a${')'.repeat(MANY)}`],
  ['words before it', `assert ${'not '.repeat(MANY)}a`],
  ['spaces', `assert (bool(a) == ${' '.repeat(MANY * 10)}\n b)`],
  ['members', `assert a${'.text.strip()'.repeat(MANY)}`],
  ['functions in one line', `x = [${'lambda a: a, '.repeat(MANY)}a]`],
  ['names', each((i) => `a${i} = bool(a)\nx = {"k${i}": a${i}}\n`)],
  ['lists', each((i) => `r${i}.append(a)\nassert r${i}[0]\n`)],
  ['requests', each((i) => `r = client.post("/a${i}")\nassert r.json()\n`)],
])('stays fast on many %s', (_, text) => {
  const files = {
    ...APP,
    [EVAL]: `from svc.core import ask\na = ask("q")\n${text}\n`,
  };
  const call = { file: FILE, line: 4, callee: 'responses.create' };
  const time = timeOf(() =>
    pythonTests({
      texts: Object.entries(files).map(([file, text]) => ({ file, text })),
      unread: [],
      projects: [''],
      calls: [call],
    }).proves(EVAL, { isEval: true, isWeak: true })(call)
  );
  expect(time).toBeLessThan(10_000);
});
