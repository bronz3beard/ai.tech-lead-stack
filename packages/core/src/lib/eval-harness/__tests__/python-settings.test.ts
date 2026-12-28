import { pythonStep } from '../python-ci';
import { settingsLeaveOut } from '../python-settings';
import type { Files } from './fixtures/graph-of';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

const TEST = 'tests/unit/test_ask.py';
const REPO: Files = {
  'app/__init__.py': '',
  'app/ask.py': `from openai import OpenAI

client = OpenAI()


def ask(q):
    res = client.responses.create(model="gpt-6.2-sol", input=q)
    open("a.txt", "w").write(res.output_text)
    return res.output_text
`,
  [TEST]: `from app.ask import ask


class TestAsk:
    def test_answer(self):
        assert ask("q")
`,
  '.github/workflows/ci.yml':
    'on: pull_request\njobs:\n  t:\n    steps:\n      - run: pytest\n',
};
const gate = (files: Files) =>
  stateOf({ ...REPO, ...files }, 'app/ask.py', 'CL-GATE');
const INI = (text: string): Files => ({ 'pytest.ini': `[pytest]\n${text}\n` });
const TOML = (text: string): Files => ({
  'pyproject.toml': `[project]\nname = "app"\n\n[tool.pytest.ini_options]\n${text}\n\n[tool.ruff]\nline-length = 100\n`,
});

describe('the settings of pytest', () => {
  it.each<[string, Files]>([
    ['its file, by --ignore', INI('addopts = -ra --ignore=tests/unit')],
    [
      'its file, by --ignore and a space',
      INI(`addopts =\n    -ra\n    --ignore ${TEST}\n    --strict-markers`),
    ],
    [
      'its file, by --ignore in a list',
      TOML('addopts = [\n  "-ra",\n  "--ignore",\n  "tests/unit/",\n]'),
    ],
    [
      'its file, by --ignore from its own folder',
      { 'tests/pytest.ini': '[pytest]\naddopts = --ignore=unit\n' },
    ],
    [
      'its file, by --ignore-glob',
      INI(`addopts = --ignore-glob='*_ask.py' --ignore=docs`),
    ],
    ['its folder, by --ignore-glob', INI('addopts = --ignore-glob=tests/u*')],
    ['its file, by a pattern', INI('addopts = --ignore-glob=tests/u[n]it')],
    ['its file, by --deselect', INI(`addopts = --deselect=${TEST}`)],
    [
      'the test, by --deselect',
      TOML(`addopts = "-q --deselect ${TEST}::TestAsk::test_answer"`),
    ],
    [
      'the test with some values, by --deselect',
      TOML(`addopts = ["--deselect=${TEST}::TestAsk::test_answer[a-b]"]`),
    ],
    ['its class, by --deselect', INI(`addopts = --deselect ${TEST}::TestAsk`)],
    ['the test, by -k', INI('addopts = -k "not Answer"')],
    ['its class, by -k', TOML(`addopts = "-q -k 'not live and not testask'"`)],
    ['its folder, by -k', TOML('addopts = ["-k", "not (live or unit)"]')],
    ['its file, by -k', TOML('addopts = "-k \\"not test_ask\\""')],
    ['each test but some, by -k', INI('addopts = -k smoke')],
    ['something that is not written, by -k', INI('addopts = -v -k')],
    ['each test outside a folder', INI('testpaths = tests/basic')],
    [
      'each test outside some folders',
      INI(
        'testpaths =\n    tests/basic\n    tests/help\n\nenv =\n    A=tests/unit'
      ),
    ],
    [
      'each test outside a list of folders',
      TOML('testpaths = [\n  "tests/basic", # not tests/unit\n  "app",\n]'),
    ],
    ['each test outside a pattern', INI('testpaths = packages/*/tests')],
    [
      'each test outside a folder, in setup.cfg',
      {
        'setup.cfg': '[metadata]\nname = app\n\n[tool:pytest]\ntestpaths = app',
      },
    ],
    [
      'each test outside a folder, in tox.ini',
      {
        'tox.ini': '[testenv]\ncommands = pytest\n\n[pytest]\ntestpaths = app',
      },
    ],
    ['its folder, by its name', INI('norecursedirs = .* build uni?')],
    ['files with its name', INI('python_files = *_test.py check_*.py')],
  ])('may leave out %s', async (_, files) => {
    expect(await gate(files)).toBe(`unknown ${TEST}`);
  });

  it.each<[string, Files]>([
    [
      'leave out other files',
      INI(
        'addopts = -ra --ignore=tests/live --ignore tests/unit/test_as.py --ignore-glob=*_live.py --ignore-glob ask*'
      ),
    ],
    [
      'leave out other tests',
      INI(
        `addopts = --deselect=tests/unit/test_other.py::TestAsk --deselect ${TEST}::test_answer`
      ),
    ],
    [
      'leave out other names',
      TOML('addopts = ["-k", "not live and not slow"]'),
    ],
    ['have an empty question', INI(`addopts = -k "" -m ''`)],
    [
      'have a comment about it',
      INI('# addopts = --ignore=tests/unit\naddopts = -ra\n; testpaths = app'),
    ],
    [
      'name them for something else',
      {
        'pyproject.toml':
          '[tool.mypy]\nexclude = ["tests/unit"]\n\n[tool.pytest.ini_options]\naddopts = "-p no:cacheprovider -W ignore::DeprecationWarning --maxfail=1 --import-mode=importlib"\nmarkers = ["slow: leave out with -k or --ignore=tests/unit"]\n',
      },
    ],
    ['name its folder', INI('testpaths = tests')],
    ['name a folder above it', INI('testpaths = ./tests/unit/ docs')],
    ['name its folder in a list', TOML('testpaths = ["app", "tests"]')],
    ['name all folders', INI('testpaths = .')],
    ['name its folder by a pattern', INI('testpaths = tests/*')],
    ['name its file', TOML(`testpaths = "${TEST}"`)],
    ['name no folder', INI('testpaths =')],
    [
      'belong to another folder',
      { 'other/pytest.ini': '[pytest]\ntestpaths = tests\naddopts = -k smoke' },
    ],
    ['take its name', TOML('python_files = ["test_*.py", "tests.py"]')],
  ])('leave the test in when they %s', async (_, files) => {
    expect(await gate(files)).toBe('present');
  });
});

it('leaves a test in doubt when its settings were not read', () => {
  const leaveOut = settingsLeaveOut({
    texts: [],
    unread: ['pyproject.toml', 'other/pytest.ini'],
  });
  expect(leaveOut(TEST).isOut).toBe(true);
  expect(
    settingsLeaveOut({ texts: [], unread: ['other/pytest.ini'] })(TEST).isOut
  ).toBe(false);
});

describe('a test in `chat/tests.py`', () => {
  const isTaken = (command: string) => {
    const [run] = pythonStep({ run: command, manifests: [] }).commands;
    const leaveOut = settingsLeaveOut({ texts: [], unread: [] });
    const { isOut, isTestOut } = leaveOut('chat/tests.py', run);
    return !isOut && !isTestOut(['ChatTest', 'test_a']);
  };
  it.each([
    'python manage.py test',
    'python manage.py test chat',
    'python manage.py test site_ ./chat/',
    'python manage.py test chat.tests',
    'python manage.py test chat.tests.ChatTest',
    'python manage.py test chat.tests.ChatTest.test_a',
    'python manage.py test -v 2 --parallel 4 --settings=site_.ci --noinput',
    'python manage.py test --verbosity 2 --keepdb --parallel',
    'python manage.py test --pattern "tests.py"',
    'python -m unittest',
    'python -m unittest chat/tests.py',
    'python -m unittest chat.tests.ChatTest',
    'pytest chat/tests.py',
  ])('is one for %s', (command) => {
    expect(isTaken(command)).toBe(true);
  });
  it.each([
    'python manage.py test site_',
    'python manage.py test chat.tests.OtherTest',
    'python manage.py test chat/tests.py',
    'python manage.py test --tag slow',
    'python manage.py test --exclude-tag=slow',
    'python manage.py test -k other',
    'python manage.py test --testrunner site_.runner.Fast',
    'python manage.py test -p "test_*.py"',
    'python -m unittest chat',
    'python -m unittest discover -p "test_*.py"',
    'pytest',
    'pytest chat',
  ])('is none for %s', (command) => {
    expect(isTaken(command)).toBe(false);
  });
});

it('stays fast on many commands with many labels', () => {
  const leaveOut = settingsLeaveOut({ texts: [], unread: [] });
  const time = timeOf(() => {
    for (let n = 0; n < 10; n++) {
      const words = Array.from({ length: 240 }, (_, i) => `a${i}.b${n}.c.d`);
      const run = { isUnittest: true, isDjango: true, dir: '', words };
      for (let i = 0; i < 1_000; i++) leaveOut(`a${i}/tests.py`, run);
    }
  });
  expect(time).toBeLessThan(4_000);
});

/** One megabyte of the same text. */
const big = (text: string) => text.repeat(1_000_000 / text.length);
it.each<[string, string]>([
  ['options', `addopts = ${big('-k "not a" ')}`],
  ['options with nothing behind them', `addopts = ${big('-k ')}`],
  ['words in a question', `addopts = -k "not a${big(' and not a')}"`],
  ['patterns', `addopts = ${big('--ignore-glob=*a*s*k* ')}`],
  ['stars', `addopts = --ignore-glob=${big('*a')}`],
  ['folders', `testpaths = ${big('a/* ')}`],
  ['stars in a folder', `testpaths = ${big('*a')}`],
  ['settings in one line', big('addopts = ')],
  ['settings', big('addopts = -q\ntestpaths = a\n')],
  ['empty lines', `addopts =${big('\n')}`],
  ['spaces', `addopts = -k${big(' ')}`],
  ['closing brackets', `testpaths = ${big(']')}a`],
  ['comments', big(' #')],
])('stays fast on many %s', (_, text) => {
  const time = timeOf(() => {
    const leaveOut = settingsLeaveOut({
      texts: [{ file: 'pytest.ini', text }],
      unread: [],
    });
    for (let i = 0; i < 20; i++)
      leaveOut(`tests/test_${i}.py`).isTestOut(['a']);
  });
  expect(time).toBeLessThan(16_000);
});
