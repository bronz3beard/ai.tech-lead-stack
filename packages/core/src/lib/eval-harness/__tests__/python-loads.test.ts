/** What the files that load before a Python test do to it. */
import type { Files } from './fixtures/graph-of';
import { plainStateOf as stateOf } from './fixtures/state-of';

const FILE = 'app/ask.py';
const TEST = 'tests/test_ask.py';
const HELPERS = 'tests/helpers.py';
const REPO: Files = {
  'app/__init__.py': '',
  [FILE]: `import sys

from openai import OpenAI

client = OpenAI()


def ask(q):
    res = client.responses.create(model="gpt-6.2-sol", input=q)
    open("a.txt", "w").write(res.output_text)
    return res.output_text
`,
  'tests/__init__.py': '',
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest\n',
};
const OPEN = 'raise NotImplementedError("Not written yet")';
const ONE = '\n\ndef one():\n    return 1\n';
const NEEDS = 'import pytest\n\nnp = pytest.importorskip("numpy")\n';
const asks = (imports = '') =>
  `${imports}from app.ask import ask\n\n\ndef test_asks():\n    assert ask("q")\n`;
const gate = (files: Files) => stateOf({ ...REPO, ...files }, FILE, 'CL-GATE');

it.each<[string, Files]>([
  [
    'a helper needs a package',
    {
      [HELPERS]: NEEDS + ONE,
      [TEST]: asks('from tests.helpers import one\n'),
    },
  ],
  [
    'a helper of the same folder needs a package',
    { [HELPERS]: NEEDS + ONE, [TEST]: asks('from .helpers import one\n') },
  ],
  [
    'a helper leaves out all that load it',
    {
      [HELPERS]:
        'import sys\n\nimport pytest\n\nif sys.platform == "win32":\n    pytest.skip("not here", allow_module_level=True)\n',
      [TEST]: asks('import tests.helpers\n'),
    },
  ],
  [
    'a helper of a helper needs a package',
    {
      'tests/arrays.py': NEEDS + ONE,
      [HELPERS]: `from tests.arrays import one\n${ONE}`,
      [TEST]: asks('from tests import helpers\n'),
    },
  ],
  [
    'a helper of conftest.py needs a package',
    {
      [HELPERS]: NEEDS + ONE,
      'tests/conftest.py': 'from tests.helpers import one\n',
      [TEST]: asks(),
    },
  ],
  [
    'the package of the tests needs a package',
    { 'tests/__init__.py': NEEDS, [TEST]: asks() },
  ],
  [
    'a helper is not written yet',
    {
      [HELPERS]: `${OPEN}${ONE}`,
      [TEST]: asks('from tests.helpers import one\n'),
    },
  ],
  [
    'a helper puts a fake in the place of the function',
    {
      [HELPERS]: `import app.ask\n\napp.ask.ask = lambda q: "yes"\n${ONE}`,
      [TEST]: asks('from tests.helpers import one\n'),
    },
  ],
])('cannot tell when %s', async (_, files) => {
  expect(await gate(files)).toBe(`unknown ${TEST}`);
});

it.each<[string, Files]>([
  [
    'a mark of another test file',
    {
      'tests/test_base.py': `import pytest\n\npytestmark = pytest.mark.skipif(True, reason="slow")\n${ONE}`,
      [TEST]: asks('from tests.test_base import one\n'),
    },
  ],
  [
    'a mark with a name',
    {
      [HELPERS]:
        'import sys\n\nimport pytest\n\non_mac = pytest.mark.skipif(sys.platform != "darwin", reason="mac")\n',
      [TEST]: asks('from tests.helpers import on_mac\n'),
    },
  ],
  [
    'a function that may skip and is not used',
    {
      [HELPERS]: `import pytest\n\n\ndef needs(name):\n    pytest.importorskip(name)\n${ONE}`,
      [TEST]: asks('from tests.helpers import one\n'),
    },
  ],
  [
    'a helper that no test here loads',
    { [HELPERS]: NEEDS + ONE, [TEST]: asks() },
  ],
])('keeps its tick beside %s', async (_, files) => {
  expect(await gate(files)).toBe('present');
});

it('takes no eval for one while a helper of it is not written', async () => {
  const evals = (top: string) => ({
    'evals/cases.py': `${top}${ONE}`,
    'evals/eval_ask.py':
      'from app.ask import ask\nfrom evals.cases import one\n\nassert ask(one()) == "a"\n',
  });
  const state = (top: string) =>
    stateOf({ ...REPO, ...evals(top) }, FILE, 'CL-EVAL');
  expect(await state('')).toBe('present');
  expect(await state(OPEN)).toBe('unknown evals/eval_ask.py');
});
