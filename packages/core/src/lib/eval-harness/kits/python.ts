import { type Kit, NOT_WRITTEN, snake } from './kit';

/** Names an `import` cannot have, as in `lambda/ask.py`. */
const KEYWORDS = new Set(
  (
    'False None True and as assert async await break class continue def del ' +
    'elif else except finally for from global if import in is lambda nonlocal ' +
    'not or pass raise return try while with yield'
  ).split(' ')
);
const canImport = (part: string) =>
  /^[\p{L}_][\p{L}\p{N}_]*$/u.test(part) && !KEYWORDS.has(part);

/** The line that imports from `file`, as a comment. */
function importOf(file: string) {
  const parts = file
    .replace(/^src\//, '')
    .replace(/(?:(?<=.)\/__init__)?\.py$/, '')
    .split('/');
  const module = parts.join('.');
  return parts.every(canImport)
    ? `# from ${module} import ask`
    : `# import importlib
# ask = importlib.import_module("${module}").ask`;
}

/** `python -m` also finds the modules in the folder it runs in. */
const run = (file: string, module: string) =>
  `${file.startsWith('src/') ? 'PYTHONPATH=src ' : ''}python -m ${module}`;

export const python: Kit = {
  project: /^(?:pyproject\.toml|setup\.py|requirements\.txt|Pipfile)$/,
  test: ({ file, name }) => [
    {
      path: `tests/test_${snake(name)}.py`,
      code: `# 1. Import the function to test:
${importOf(file)}


def test_${snake(name)}():
    # 2. Call it with a model that always gives the same answer, and check the result.
    raise NotImplementedError("${NOT_WRITTEN}")
`,
    },
  ],
  ci: ({ file }) => [
    'uses: actions/setup-python@v6\nwith: { python-version: 3.x }',
    'run: pip install -r requirements.txt pytest # or how this project installs its packages',
    `run: ${run(file, 'pytest')}`,
  ],
};
