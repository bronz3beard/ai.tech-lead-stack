import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { renderReport } from '../report';
import { runHarness } from '../run-harness';
import { ladderV1 } from './fixtures/inputs';

const APP = `import subprocess
from openai import OpenAI
client = OpenAI()
def ask(q):
    return client.responses.create(model="gpt-6.2-sol", input=q)
`;
const CI = (run: string) =>
  `on: pull_request\njobs:\n  t:\n    steps:\n      - uses: actions/checkout@v7\n      - run: pip install -r requirements.txt\n      - run: ${run}\n`;
const WF = '.github/workflows/ci.yml';

/** The gate and priority of the call in `svc/app.py`. */
async function gate(files: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'eh-python-'));
  try {
    const all = { 'svc/app.py': APP, ...files };
    for (const [file, text] of Object.entries(all)) {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await writeFile(path.join(root, file), text);
    }
    const graph = await runHarness({
      root,
      mode: 'script-only',
      ladder: ladderV1,
      now: new Date('2026-12-24T00:00:00Z'),
    });
    const t = graph.touchpoints.find((t) => t.file === 'svc/app.py')!;
    const gap = graph.gaps.find(
      (g) => g.touchpointId === t.id && g.requirement === 'CL-GATE'
    );
    const mark = t.present.includes('CL-GATE')
      ? '✓'
      : t.unknown.includes('control:CL-GATE')
        ? '?'
        : '✗';
    expect(gap !== undefined).toBe(mark === '✗');
    return { mark, gap, t, graph };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const TEST = {
  'tests/test_app.py':
    'from svc.mid import run\ndef test_run():\n    run("q")\n',
};
const TEST_CASE =
  'from svc.mid import run\nclass T(unittest.TestCase):\n    def test_run(self):\n        run("q")\n';
const MID = { 'svc/mid.py': 'from .app import ask\nrun = ask\n' };
const OTHER = { 'tests/test_x.py': 'import json\ndef test_x(): pass\n' };

describe('CL-GATE of a Python call', () => {
  it.each<[string, Record<string, string>, string]>([
    [
      'a test reaches it through another module, and CI runs pytest',
      { ...TEST, ...MID, [WF]: CI('pytest -q') },
      '✓',
    ],
    [
      'no test reaches it, and everything was seen',
      { ...OTHER, [WF]: CI('pytest -q') },
      '✗',
    ],
    [
      'a test imports by name',
      {
        'tests/test_x.py': 'import importlib\nimportlib.import_module(name)\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    ['the pull request runs make', { ...OTHER, [WF]: CI('make test') }, '?'],
    [
      'a test reaches it, but CI runs only jest',
      { ...TEST, ...MID, [WF]: CI('npx jest') },
      '✗',
    ],
    ['another CI', { ...OTHER, '.gitlab-ci.yml': 'a: 1' }, '?'],
    [
      'a workflow that calls another',
      {
        ...OTHER,
        [WF]: 'on: pull_request\njobs:\n  a:\n    uses: ./.github/workflows/t.yml\n',
      },
      '?',
    ],
    ['a test file not read', { ...OTHER, 'tests/test_b.py': '\0' }, '?'],
    [
      'a file that only may be a test',
      { 'svc/tests.py': 'from svc.app import ask\n', [WF]: CI('pytest') },
      '?',
    ],
    [
      'a settings string that leads to it',
      {
        ...OTHER,
        ...MID,
        'manage.py': 'os.environ["SETTINGS"] = "svc.mid"\n',
        [WF]: CI('python -m unittest'),
      },
      '?',
    ],
    [
      'a conftest beside the test',
      {
        'tests/unit/test_x.py': 'def test_x(answer): assert answer\n',
        'tests/conftest.py':
          'import pytest\nfrom svc import app\n@pytest.fixture\ndef answer():\n    return app.ask("q")\n',
        [WF]: CI('uv run pytest'),
      },
      '✓',
    ],
    [
      'a module that is in two places',
      { ...TEST, ...MID, 'src/svc/mid.py': '', [WF]: CI('pytest') },
      '?',
    ],
    [
      'a test that runs the package: python -m svc',
      {
        'tests/test_x.py': 'run([sys.executable, "-m", "svc"])\n',
        'svc/__main__.py': 'from svc import app\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'a mock of a module name found elsewhere',
      {
        'tests/test_x.py': 'patch("app.client")\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'importorskip',
      {
        'tests/test_x.py': 'm = pytest.importorskip("app")\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'an entry point in pyproject.toml',
      {
        ...OTHER,
        'svc/cli.py': 'from svc import app\n',
        'pyproject.toml': '[project.scripts]\nmycli = "svc.cli:main"\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'a plugin in pytest.ini',
      {
        ...OTHER,
        ...MID,
        'pytest.ini': '[pytest]\naddopts = -p svc.mid\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'doctests turned on in the settings',
      {
        ...OTHER,
        'pytest.ini': '[pytest]\naddopts = --doctest-modules\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'a package whose folder has another name',
      {
        ...OTHER,
        'setup.py': 'setup(package_dir={"mypkg": "svc"})\n',
        [WF]: CI('pytest'),
      },
      '?',
    ],
    [
      'the usual src mapping',
      {
        ...OTHER,
        'setup.cfg': '[options]\npackage_dir =\n    = src\npackages = find:\n',
        'pyproject.toml':
          '[project]\nname = "svc"\n\n[tool.setuptools.package-dir]\n"" = "src"\n\n[tool.x]\na = "b"\n',
        [WF]: CI('pytest'),
      },
      '✗',
    ],
    [
      'unittest, and a TestCase it finds',
      {
        ...MID,
        'tests/test_app.py': TEST_CASE,
        'tests/__init__.py': '',
        [WF]: CI('python -m unittest'),
      },
      '✓',
    ],
    [
      'unittest, and a test folder that is no package',
      {
        ...MID,
        'tests/test_app.py': TEST_CASE,
        [WF]: CI('python -m unittest'),
      },
      '?',
    ],
    [
      'a job that needs a skipped one',
      {
        ...TEST,
        ...MID,
        [WF]: 'on: pull_request\njobs:\n  a:\n    if: false\n    steps:\n      - run: echo\n  t:\n    needs: a\n    steps:\n      - run: pytest\n',
      },
      '?',
    ],
    [
      'a shell that goes on after a failure',
      { ...TEST, ...MID, [WF]: `${CI('pytest')}        shell: bash {0}\n` },
      '?',
    ],
    [
      'a custom shell with other flags',
      {
        ...TEST,
        ...MID,
        [WF]: `${CI('pytest')}        shell: bash --noprofile --norc {0}\n`,
      },
      '?',
    ],
    [
      'the default Windows shell',
      {
        ...TEST,
        ...MID,
        [WF]: CI('pytest').replace(
          '    steps:',
          '    runs-on: windows-latest\n    steps:'
        ),
      },
      '?',
    ],
    [
      'a step in ./',
      {
        ...TEST,
        ...MID,
        [WF]: `${CI('pytest')}        working-directory: ./\n`,
      },
      '✓',
    ],
    [
      'unittest, and a test only pytest finds',
      {
        ...MID,
        'tests/app_test.py': TEST_CASE,
        [WF]: CI('python -m unittest'),
      },
      '?',
    ],
    ...(
      [
        ['a failure that is ignored', '        continue-on-error: true\n'],
        ['a step that never runs', '        if: false\n'],
        ['a step in another folder', '        working-directory: other\n'],
        [
          'options from a variable',
          '        env: { PYTEST_ADDOPTS: -k fast }\n',
        ],
      ] as const
    ).map(([label, line]): [string, Record<string, string>, string] => [
      label,
      { ...TEST, ...MID, [WF]: CI('pytest') + line },
      '?',
    ]),
    [
      'a step in the folder of the call',
      {
        'svc/tests/test_app.py':
          'from svc import app\ndef test_ask():\n    app.ask("q")\n',
        [WF]: `${CI('pytest')}        working-directory: ./svc/\n`,
      },
      '✓',
    ],
    [
      'a job for pushes only',
      {
        ...TEST,
        ...MID,
        [WF]: CI('pytest').replace(
          '    steps:',
          "    if: github.event_name == 'push'\n    steps:"
        ),
      },
      '?',
    ],
    [
      'a script action',
      {
        ...OTHER,
        [WF]: CI('pytest').replace('checkout@v7', 'github-script@v8'),
      },
      '?',
    ],
  ])('%s', async (_label, files, expected) => {
    expect((await gate(files)).mark).toBe(expected);
  });

  it('ranks the gap above 0, as a lower bound', async () => {
    const { gap, t } = await gate({ ...OTHER, [WF]: CI('pytest') });
    expect(t.blast).toBe(2);
    // (1 + blast 2) × 1 × 1 × ¾: three of four requirements are known not to be
    // met, the gate and, with neither in the repository, the eval and the judge.
    expect(gap!.priority).toBe(2.25);
    expect(gap!.lowerBound).toBe(true);
    expect(t.unknown).toEqual(['control:CL-TYPE']);
  });

  it('stays fast on jobs that need each other many times', async () => {
    const needs = (i: number) => Array(300).fill(`j${i}`).join(', ');
    const jobs = [1, 2, 3, 4].map(
      (i) =>
        `  j${i}:\n    needs: [${needs(i - 1)}]\n    steps:\n      - run: echo\n`
    );
    const { user } = process.cpuUsage();
    const text = `on: pull_request\njobs:\n  j0:\n    steps:\n      - run: pytest\n${jobs.join('')}`;
    expect((await gate({ ...TEST, ...MID, [WF]: text })).mark).toBe('✓');
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
  }, 30_000);

  it.each([
    ['npm test', { pretest: 'jest', test: 'pytest' }],
    ['npm test', { pretest: 'pytest', test: 'vitest run' }],
    [
      'npm run test:py && npm test',
      { 'test:py': 'pytest', test: 'vitest run' },
    ],
    ['npm test', { test: 'pytest && vitest run' }],
    ['npx mocha *.test.ts && npm test', { test: 'pytest' }],
    ['npx playwright test a.test && npm test', { test: 'pytest' }],
    ['pnpm -r test', { test: 'pytest && jest' }],
  ])(
    'keeps the gate of a TypeScript call: %s with %j',
    async (run, scripts) => {
      const { graph } = await gate({
        'a.ts': "import { generateText } from 'ai';\ngenerateText({});\n",
        'a.test.ts': "import './a';\nit('runs', () => {});\n",
        [WF]: CI(run),
        'package.json': JSON.stringify({ scripts }),
      });
      const call = graph.touchpoints.find((t) => t.file === 'a.ts');
      expect(call?.present).toContain('CL-GATE');
    }
  );

  it('does not let pytest gate a TypeScript call, also through npm test', async () => {
    const ts = {
      'web/a.ts': "import { generateText } from 'ai';\ngenerateText({});\n",
      'web/a.test.ts': "import './a';\nit('runs', () => {});\n",
    };
    const setups: Record<string, string>[] = [
      { [WF]: CI('pytest') },
      { [WF]: CI('npm test'), 'package.json': '{"scripts":{"test":"pytest"}}' },
    ];
    for (const files of setups) {
      const { graph } = await gate({ ...ts, ...TEST, ...MID, ...files });
      expect(
        graph.touchpoints.map((t) => [t.file, t.present.includes('CL-GATE')])
      ).toEqual([
        ['svc/app.py', true],
        ['web/a.ts', false],
      ]);
    }
  });

  it('keeps the gate of a TypeScript call when a step also runs pytest', async () => {
    const { graph } = await gate({
      'web/a.ts': "import { generateText } from 'ai';\ngenerateText({});\n",
      'web/a.test.ts': "import './a';\nit('runs', () => {});\n",
      'package.json': '{"scripts":{"test":"mocha web"}}',
      [WF]: CI('|\n          pytest\n          npm test'),
    });
    const ts = graph.touchpoints.find((t) => t.file === 'web/a.ts')!;
    expect(ts.present).toContain('CL-GATE');
  });

  it.each([
    ['{ branches: [main] }', '✓'],
    ["{ paths: ['svc/**'] }", '✓'],
    ["{ paths: ['docs/**'] }", '?'],
    ['{ types: [labeled] }', '?'],
  ])(
    'is no tick when it need not start for the change: %s',
    async (on, mark) => {
      const text = CI('pytest').replace(
        'on: pull_request',
        `on:\n  pull_request: ${on}`
      );
      expect((await gate({ ...TEST, ...MID, [WF]: text })).mark).toBe(mark);
    }
  );

  it('stays fast on a hostile 1 MB file', async () => {
    const { user } = process.cpuUsage();
    for (const part of ['a', 'a.', 'a/', 'a:', '-m a '])
      await gate({
        'tests/test_x.py': `X = "${part.repeat(990_000 / part.length)}"\n`,
        'pyproject.toml': `x = "${part.repeat(990_000 / part.length)}"\n`,
        [WF]: CI('pytest'),
      });
    await gate({ 'pyproject.toml': 'package_dir '.repeat(80_000) });
    // The time of this process, so that a busy machine does not count.
    expect(process.cpuUsage().user - user).toBeLessThan(6 * 8_000_000);
  }, 90_000);

  it('gives identical output for the same input', async () => {
    const files = { ...TEST, ...MID, [WF]: CI('pytest') };
    const [a, b] = [await gate(files), await gate(files)];
    const kinds = new Map();
    expect(JSON.stringify(a.graph)).toBe(JSON.stringify(b.graph));
    expect(renderReport({ graph: a.graph, kinds })).toBe(
      renderReport({ graph: b.graph, kinds })
    );
  });
});

describe('a Python test that a person still has to write', () => {
  const T = 'tests/test_app.py';
  const OPEN = 'raise NotImplementedError("Not written yet")';
  const IMPORT = 'import pytest\nfrom svc.app import ask, title\n';
  const ASKS = 'def test_asks():\n    assert ask("x")\n';
  const TITLE = 'def test_title():\n    assert title("x") == "x"\n';
  const LATER = `def test_later():\n    ${OPEN}\n`;
  const APP_FILE = {
    'svc/app.py': `${APP}def title(text):\n    return text[:20]\n`,
    [WF]: CI('pytest'),
  };
  /** The gate, with the files that the report names for it. */
  const gateOf = async (files: Record<string, string>) => {
    const { mark, t, graph } = await gate({ ...APP_FILE, ...files });
    const named = graph.notes.filter(
      (n) => n.touchpointId === t.id && n.rung === 'CL-GATE'
    );
    return [mark, ...named.flatMap((n) => n.evidence)];
  };

  it.each<[string, string]>([
    ['after a written one', `${ASKS}\n${TITLE}\n${LATER}`],
    [
      'before a written one, in a class',
      `class TestApp:\n    def test_later(self):\n        # ask it something unknown\n        ${OPEN}\n\n    def test_asks(self):\n        assert ask(title("x"))\n`,
    ],
    [
      'with rows and settings over more lines',
      `@pytest.mark.parametrize(\n    "q",\n    ["a", "b"],\n)\nasync def test_later(\n    q,\n):\n    text = """\nfree text\n"""\n    ${OPEN}\n\n${ASKS}\n${TITLE}`,
    ],
    [
      'that asks the same',
      `${ASKS}\n${TITLE}\ndef test_later():\n    answer = ask("y")\n    ${OPEN}\n`,
    ],
    [
      'beside a helper of the written one',
      `def answer(q):\n    return ask(title(q))\n\ndef test_asks():\n    assert answer("x")\n\n${LATER}`,
    ],
    [
      'and a helper that no written one uses',
      `def answer(q):\n    ${OPEN}\n\n${ASKS}\n${TITLE}`,
    ],
    [
      'and a fixture that no written one uses',
      `@pytest.fixture\ndef test_client():\n    ${OPEN}\n\n${ASKS}\n${TITLE}`,
    ],
  ])('leaves out only the test %s', async (_label, text) => {
    expect(await gateOf({ [T]: IMPORT + text })).toEqual(['✓']);
  });

  it.each<[string, string]>([
    [
      'only the open test asks',
      `${IMPORT}${TITLE}\ndef test_asks():\n    answer = ask("x")\n    ${OPEN}\n`,
    ],
    [
      'only the open test asks, through the module',
      `from svc import app as own\ndef test_title():\n    assert own.title("x")\n\ndef test_asks():\n    answer = own.ask("x")\n    ${OPEN}\n`,
    ],
    [
      'only the open test asks, with an import of its own',
      `def test_sum():\n    assert 1 + 1 == 2\n\ndef test_asks():\n    from svc.app import ask\n    ${OPEN}\n`,
    ],
    [
      'only the open test uses the helper that asks',
      `${IMPORT}def first(q):\n    return ask(q)\n\ndef answer(q):\n    return first(q)\n\n${TITLE}\ndef test_asks():\n    answer("x")\n    ${OPEN}\n`,
    ],
    [
      'the written test uses an open helper',
      `${IMPORT}def answer(q):\n    ${OPEN}\n\ndef test_asks():\n    assert ask(answer("x"))\n\n${TITLE}`,
    ],
    [
      'the written test uses an open fixture',
      `${IMPORT}@pytest.fixture\ndef client():\n    ${OPEN}\n\ndef test_asks(client):\n    assert ask("x")\n\n${TITLE}`,
    ],
    [
      'a setup is open',
      `${IMPORT}class TestApp:\n    def setup_method(self):\n        ${OPEN}\n\n    def test_asks(self):\n        assert ask(title("x"))\n`,
    ],
  ])('could not tell when %s', async (_label, text) => {
    expect(await gateOf({ [T]: text })).toEqual(['?', T]);
  });

  it.each(['tests/conftest.py', 'conftest.py', 'tests/helpers.py'])(
    'counts an open line in %s only for a test that uses it',
    async (file) => {
      const from = file.includes('helpers')
        ? 'from tests.helpers import client\n'
        : '';
      const files = {
        'tests/__init__.py': '',
        [file]: `import pytest\n@pytest.fixture\ndef client():\n    ${OPEN}\n`,
      };
      const uses = 'def test_asks(client):\n    assert ask("x")\n';
      expect(
        await gateOf({ ...files, [T]: `${IMPORT}${from}${ASKS}${TITLE}` })
      ).toEqual(['✓']);
      expect(
        (await gateOf({ ...files, [T]: `${IMPORT}${from}${uses}${TITLE}` }))[0]
      ).toBe('?');
    }
  );

  it('is a gap while every test of the file is open', async () => {
    const asks = `def test_asks():\n    answer = ask("x")\n    ${OPEN}\n`;
    expect(await gateOf({ [T]: `${IMPORT}${asks}\n${LATER}` })).toEqual(['✗']);
    // Another test file changes nothing, unless it asks.
    expect(await gateOf({ [T]: IMPORT + asks, ...OTHER })).toEqual(['✗']);
    expect(
      await gateOf({
        [T]: IMPORT + asks,
        'tests/test_b.py': `${IMPORT}${ASKS}${TITLE}`,
      })
    ).toEqual(['✓']);
  });

  it('stays fast on a long file with one open test', async () => {
    const { user } = process.cpuUsage();
    const helpers = Array.from(
      { length: 10_000 },
      (_, i) => `def a${i}():\n    return a${i + 1}()\n`
    );
    for (const text of [
      `${helpers.join('')}def test_x():\n    a0()\n    ${OPEN}\n${ASKS}`,
      `${'from svc.app import ask\n'.repeat(20_000)}${LATER}${ASKS}`,
      `${`def test_y():\n    ask()\n    ${OPEN}\n`.repeat(6_000)}${ASKS}`,
    ])
      await gateOf({ [T]: text });
    expect(process.cpuUsage().user - user).toBeLessThan(6 * 2_000_000);
  }, 30_000);
});
