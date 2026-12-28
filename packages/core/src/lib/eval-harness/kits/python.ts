import { NOT_WRITTEN } from '../not-written';
import { type Kit, type KitPlace, runWith, snake, TOO_FEW } from './kit';

/** Names an `import` cannot have, as in `lambda/ask.py`. */
const KEYWORDS = new Set(
  (
    'False None True and as assert async await break class continue def del ' +
    'elif else except finally for from global if import in is lambda nonlocal ' +
    'not or pass raise return try while with yield'
  ).split(' ')
);
const canImport = (part: string) =>
  /^[\p{L}_][\p{L}\p{Nd}_]*$/u.test(part) && !KEYWORDS.has(part);

/** The names in the import of `file`. */
const partsOf = (file: string) =>
  file
    .replace(/^src\//, '')
    .replace(/(?:(?<=.)\/__init__)?\.py$/, '')
    .split('/');

/** Why there can be no import of `file`; '' when there can be one. */
const noImport = (file: string) =>
  partsOf(file).some((part) => part.includes('.'))
    ? `Python cannot import this file, because a name in its path has a dot. Rename it, or load it by its path:
import importlib.util
spec = importlib.util.spec_from_file_location("ask", "${file}")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)`
    : '';

/** The line that imports from `file`, as a comment. */
function importOf(file: string) {
  const parts = partsOf(file);
  const module = parts.join('.');
  return parts.every(canImport)
    ? `# from ${module} import ask`
    : `# import importlib
# ask = importlib.import_module("${module}").ask`;
}

/** `python -m` also finds the modules in the folder it runs in. */
const run = (file: string, module: string) =>
  `${file.startsWith('src/') ? 'PYTHONPATH=src ' : ''}python -m ${module}`;

/** What pip installs: the project itself when it has no list of its packages. */
function packagesOf({ sources }: KitPlace) {
  const has = (name: string) => sources.some(({ file }) => file === name);
  return !has('requirements.txt') && (has('pyproject.toml') || has('setup.py'))
    ? '.'
    : '-r requirements.txt';
}

/** With no list of packages, setuptools takes every folder for one and stops when
 * it finds two. It leaves out `tests`, but not `evals`. */
function findOf(place: KitPlace) {
  const [top, below] = place.file.split('/');
  return packagesOf(place) === '.' && below && top !== 'src'
    ? `# If "pip install ." finds too many packages now, add this to pyproject.toml:
# [tool.setuptools.packages.find]
# include = ["${top}*"]
`
    : '';
}

export const python: Kit = {
  project: /^(?:pyproject\.toml|setup\.py|requirements\.txt|Pipfile)$/,
  shape: {
    needs: `pydantic (tried with 2.14; the clients of OpenAI, Anthropic and Ollama bring it), with
from pydantic import BaseModel`,
    fields: `class Answer(BaseModel):
    replace_with_your_fields: str`,
    check: 'answer = Answer.model_validate_json(text)',
  },
  limit: {
    code: `def fit_to_context(text, max_tokens):
    """Stops when a text is too long: a local model cuts it without saying so."""
    size = len(str(text))
    if size > max_tokens * 4:
        raise ValueError(f"The input has {size} characters; {max_tokens} tokens are about {max_tokens * 4}.")
    return text
`,
    use: '  fit_to_context(prompt, 3000) in place of prompt',
  },
  retry: `# Put the class Answer above the loop.
for attempt in (1, 2):
    try:
        raise NotImplementedError("${NOT_WRITTEN}")
        # text = the answer of your own call
        # answer = Answer.model_validate_json(text)
        # break
    except ValueError:  # what pydantic and json raise when the answer does not fit
        if attempt == 2:
            raise`,
  test: ({ file, name, evalName }) =>
    noImport(file) || [
      {
        // pytest stops at two test files of one name, also in different folders.
        path: `tests/test_${snake(evalName)}.py`,
        code: `# Needs pytest (tried with 9.2).
# 1. Import the function to test:
${importOf(file)}


def test_${snake(name)}():
    # 2. Call it with a model that always gives the same answer, and check the result.
    raise NotImplementedError("${NOT_WRITTEN}")
`,
      },
    ],
  ci: (place) => ({
    setup: 'actions/setup-python@v6\nwith: { python-version: 3.x }',
    steps: [
      `pip install ${packagesOf(place)} pytest # or how this project installs its packages`,
      run(place.file, 'pytest'),
    ],
  }),
  eval: (place) =>
    noImport(place.file) || [
      {
        path: `evals/eval_${snake(place.evalName)}.py`,
        code: `# ${runWith(place, run(place.file, `evals.eval_${snake(place.evalName)}`))}
${findOf(place)}import json
import sys

# 1. Import the function that makes the model call:
${importOf(place.file)}


def answer(question):
    # 2. Call it here with what it needs, and return its answer as text.
    raise NotImplementedError("${NOT_WRITTEN}")


# 3. Write your own cases in this file:
with open("${place.cases}", encoding="utf-8") as file:
    cases = json.load(file)
if len(cases) < 3 or not all(case["must"] for case in cases):
    sys.exit("${TOO_FEW}")

failed = 0
for case in cases:
    text = answer(case["input"]).lower()
    ok = all(word.lower() in text for word in case["must"])
    ok = ok and not any(word.lower() in text for word in case["mustNot"])
    print("PASS" if ok else "FAIL", case["id"])
    failed += not ok
sys.exit(1 if failed else 0)
`,
      },
    ],
};
