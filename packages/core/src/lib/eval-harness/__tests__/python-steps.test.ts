import { pythonStep } from '../python-ci';
import type { Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

const FILE = 'app/ask.py';
const TEST = 'tests/unit/test_ask.py';
const CI = '.github/workflows/ci.yml';
const REPO: Files = {
  'app/__init__.py': '',
  [FILE]: `from openai import OpenAI

client = OpenAI()


def ask(q):
    res = client.responses.create(model="gpt-6.2-sol", input=q)
    open("a.txt", "w").write(res.output_text)
    return res.output_text
`,
  'tests/__init__.py': '',
  'tests/unit/__init__.py': '',
  [TEST]: `from unittest import TestCase

from app.ask import ask


class TestAsk(TestCase):
    def test_answer(self):
        assert ask("q")
`,
};
const step = (run: string, more = '') => ({
  [CI]: `on: pull_request\njobs:\n  t:\n    steps:\n      - run: ${JSON.stringify(run)}\n${more}`,
});
const state = (files: Files, check = 'CL-GATE') =>
  stateOf({ ...REPO, ...files }, FILE, check);

describe('a step that runs pytest', () => {
  it.each([
    'pytest -k smoke',
    'pytest -k "not answer"',
    "pytest -vk 'not (live or testask)'",
    'pytest -m slow',
    'pytest --ignore=tests',
    'pytest --ignore tests/unit -q',
    "pytest --ignore-glob='*_ask.py'",
    `pytest --deselect ${TEST}::TestAsk::test_answer`,
    'pytest other/',
    'pytest -v other tests/unit/test_other.py',
    `pytest ${TEST}::TestOther`,
    `pytest ${TEST}::TestAsk::test_ans`,
    'python -m pytest -k smoke',
    'uv run pytest tests/basic',
    'poetry run pytest -m slow',
    'coverage run -m pytest other',
    'cd other && pytest',
    'cd other\npytest tests',
    'pytest --cov tests other',
    'python -m unittest discover -s other',
    'python -m unittest discover -p "check_*.py"',
    'python -m unittest tests.unit.test_other',
    'python -m unittest -k smoke',
  ])('gives no tick to a test that it leaves out: %s', async (run) => {
    expect(await state(step(run))).toBe(`unknown ${CI}`);
  });

  it.each([
    'pytest $ARGS',
    'pytest "$GITHUB_WORKSPACE/tests"',
    'pytest -k "$WORDS"',
    'pytest -k',
    'pytest --shard-id=1 --num-shards=4',
    'pytest --last-failed',
    'pytest -c ci.ini',
    'pytest -o testpaths=other',
    'pytest --pyargs app',
    'cd $DIR && pytest',
    'cd "${{ matrix.dir }}" && pytest',
    'python -m unittest $ARGS',
    'python -m unittest --other',
  ])('leaves it in doubt when a flag cannot be read: %s', async (run) => {
    expect(await state(step(run))).toBe(`unknown ${CI}`);
  });

  it.each([
    'pytest',
    'pytest -q -x -vv -ra --tb=short --maxfail 2 --color=yes',
    'pytest tests',
    'pytest ./tests/unit/ -n auto --dist loadfile',
    'pytest -n4 -p no:cacheprovider -W ignore::DeprecationWarning tests',
    'pytest -k "not live and not slow"',
    'pytest -m "not slow" --cov=app --cov-report=xml tests/',
    'pytest --cov app --cov-report term-missing --junitxml=report.xml',
    'pytest --cov=${PKG} --durations=10',
    `pytest ${TEST}`,
    `pytest "${TEST}::TestAsk"`,
    `pytest other ${TEST}::TestAsk::test_answer`,
    'pytest tests/*/test_*.py',
    'pytest --ignore=docs --ignore=tests/live',
    'pytest -o pythonpath=. tests',
    'cd tests && pytest unit',
    'cd other && cd .. && pytest tests',
    'pytest other\npytest tests/unit',
    'uv run python -m pytest --strict-markers',
    'python -m unittest',
    'python -m unittest discover -v -s tests -p "test_*.py"',
    'python -m unittest discover tests',
    'python -m unittest tests.unit.test_ask -v',
  ])('gives a tick to a test that it surely runs: %s', async (run) => {
    expect(await state(step(run))).toBe('present');
  });

  it('reads the flags in a package script too', async () => {
    const files = (test: string) => ({
      ...step('npm test'),
      'package.json': JSON.stringify({ scripts: { test } }),
    });
    expect(await state(files('pytest tests'))).toBe('present');
    expect(await state(files('pytest -k smoke'))).toBe(`unknown ${CI}`);
    for (const set of [
      "PYTEST_ADDOPTS='-k smoke' pytest",
      'PYTEST_ADDOPTS=$WORDS pytest',
      "export PYTEST_ADDOPTS='-k smoke' && pytest",
    ])
      expect(await state(files(set))).toBe(`unknown ${CI}`);
    expect(await state(files("PYTEST_ADDOPTS='--color=yes' pytest"))).toBe(
      'present'
    );
  });

  it('starts in the folder of the step', async () => {
    const at = (dir: string) => `        working-directory: ${dir}\n`;
    expect(await state(step('pytest unit', at('tests')))).toBe('present');
    expect(await state(step('pytest ../tests', at('app')))).toBe('present');
    expect(await state(step('pytest', at('app')))).toBe(`unknown ${CI}`);
  });

  it('knows the flags that a conftest.py adds', async () => {
    const conftest = (name: string) => ({
      'tests/conftest.py': `def pytest_addoption(parser):\n    parser.addoption("${name}", action="store_true")\n`,
    });
    const run = step('pytest --runslow');
    expect(await state({ ...run, ...conftest('--runslow') })).toBe('present');
    expect(await state({ ...run, ...conftest('--other') })).toBe(
      `unknown ${CI}`
    );
  });
});

describe('a path in a step', () => {
  const SETTINGS = { 'pytest.ini': '[pytest]\ntestpaths = other\n' };
  it('goes before the folders of the settings', async () => {
    for (const check of ['CL-GATE', 'CL-TEST']) {
      const named = { ...SETTINGS, ...step(`pytest -q ${TEST}`) };
      expect(await state(named, check)).toBe('present');
      const other = { ...SETTINGS, ...step('pytest') };
      expect(await state(other, check)).not.toBe('present');
    }
  });
  it('is no gate under a condition, but the test counts', async () => {
    const run = step(`pytest ${TEST}`, "        if: matrix.os == 'linux'\n");
    expect(await state({ ...SETTINGS, ...run }, 'CL-TEST')).toBe('present');
    expect(await state({ ...SETTINGS, ...run })).toBe('unknown');
  });
  it('does not go before the other settings', async () => {
    const files = {
      'pytest.ini': '[pytest]\ntestpaths = other\naddopts = -k smoke\n',
      ...step(`pytest ${TEST}`),
    };
    expect(await state(files)).toBe(`unknown ${TEST}`);
  });
});

it('stays fast on hostile steps', () => {
  const parts = ['-k "a" ', '--a=b ', '"a ', "' ", 'tests ', '-', '-k ', 'a::'];
  for (const part of [...parts, 'cd a\npytest\n', '\\"', '= ', '$ ']) {
    const run = `pytest ${part.repeat(1_000_000 / part.length)}`;
    expect(timeOf(() => pythonStep({ run, manifests: [] }))).toBeLessThan(
      16_000
    );
  }
});
it('stays fast on many different steps', async () => {
  const steps = Array.from(
    { length: 3_000 },
    (_, i) => `      - run: pytest -k "not a${i}" tests\n`
  );
  const tests = Array.from(
    { length: 2_000 },
    (_, i) => `def test_a${i}():\n    ask("q")\n`
  );
  const files = {
    ...REPO,
    [TEST]: `from app.ask import ask\n${tests.join('')}`,
    ...step('pytest other', steps.join('')),
  };
  const { user } = process.cpuUsage();
  await stateOf(files, FILE, 'CL-GATE');
  expect(process.cpuUsage().user - user).toBeLessThan(20 * 1_000_000);
}, 60_000);
