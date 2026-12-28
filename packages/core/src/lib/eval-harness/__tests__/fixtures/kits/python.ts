import { indented, type KitRows, uncomment } from './rows';

const FILE = 'app/ask.py';
const CALL = [
  'response = client.responses.create(model="qwen3:8b", input=prompt)',
  'text = response.output_text',
];
const CHECK = ['answer = Answer.model_validate_json(text)'];
const SHAPE = `    class Answer(BaseModel):
        replace_with_your_fields: str
`;

export const python: KitRows = {
  language: 'python',
  file: FILE,
  code: `import json
from openai import OpenAI

client = OpenAI(base_url="http://localhost:11434/v1", api_key="ollama")


# BESIDE
def ask(prompt):
    # BEFORE
${indented('    ', CALL)}    # AFTER
    data = json.loads(text)
    with open("answer.txt", "w") as file:
        file.write(data["status"])
    return text
`,
  written: {
    'CL-GATE': [
      [
        'tests/test_app_ask_ee470481.py',
        '# from app.ask import',
        'from app.ask import',
      ],
      [
        'tests/test_app_ask_ee470481.py',
        'raise NotImplementedError("Not written yet")',
        'assert "ok" in ask("a question")',
      ],
    ],
    'CL-EVAL': [
      [
        'evals/eval_app_ask_ee470481.py',
        '# from app.ask import',
        'from app.ask import',
      ],
      [
        'evals/eval_app_ask_ee470481.py',
        'raise NotImplementedError("Not written yet")',
        'return ask(question)',
      ],
    ],
    'CL-TYPE': [
      [FILE, 'import json\n', 'import json\nfrom pydantic import BaseModel\n'],
      ...uncomment(FILE, CHECK),
      [FILE, '    data = json.loads(text)\n', ''],
      [FILE, 'data["status"]', 'answer.replace_with_your_fields'],
    ],
    'LR7-context-budget': [
      [FILE, 'input=prompt', 'input=fit_to_context(prompt, 3000)'],
    ],
    'LR7-retry': [
      [FILE, indented('    ', CALL), ''],
      [FILE, SHAPE, ''],
      [FILE, indented('    ', CHECK), ''],
      [
        FILE,
        '    # Put the class Answer above the loop.\n',
        `${SHAPE}    # Put the class Answer above the loop.\n`,
      ],
      [FILE, '            raise NotImplementedError("Not written yet")\n', ''],
      [
        FILE,
        '            # text = the answer of your own call\n',
        indented('            ', CALL),
      ],
      ...uncomment(FILE, [...CHECK, 'break']),
    ],
  },
  packages: ['pytest', 'pydantic'],
  names: [
    {
      file: 'app/ask.py',
      test: 'tests/test_app_ask_ee470481.py',
      eval: 'evals/eval_app_ask_ee470481.py',
      holds: [
        '# from app.ask import ask',
        '- run: pip install -r requirements.txt pytest # or',
        '- run: python -m pytest',
        '# Run it with: python -m evals.eval_app_ask_ee470481',
        'open("evals/app--ask-ee470481.json"',
      ],
    },
    {
      file: 'src/app/ask.py',
      test: 'tests/test_src_app_ask_2fd4c00b.py',
      eval: 'evals/eval_src_app_ask_2fd4c00b.py',
      holds: [
        '# from app.ask import ask',
        '- run: PYTHONPATH=src python -m pytest',
        'with: PYTHONPATH=src python -m evals.eval_src_app_ask_2fd4c00b',
      ],
    },
    {
      file: 'app/__init__.py',
      test: 'tests/test_app___init___9cec7b11.py',
      eval: 'evals/eval_app___init___9cec7b11.py',
      holds: ['# from app import ask', 'def test_app():'],
    },
    {
      // A framework gives this name, and it says enough.
      file: 'app/route.py',
      test: 'tests/test_app_route_1a4392d7.py',
      eval: 'evals/eval_app_route_1a4392d7.py',
      holds: ['def test_route():'],
    },
    {
      file: 'app/my-ask.py',
      test: 'tests/test_app_my_ask_805f0467.py',
      eval: 'evals/eval_app_my_ask_805f0467.py',
      holds: [
        'import_module("app.my-ask").ask',
        'def test_my_ask():',
        'open("evals/app--my-ask-805f0467.json"',
      ],
    },
    {
      file: 'lambda/ask.py',
      test: 'tests/test_lambda_ask_a26ca3bd.py',
      eval: 'evals/eval_lambda_ask_a26ca3bd.py',
      holds: ['import_module("lambda.ask").ask'],
    },
    {
      // An import reads each dot as a step into a folder.
      file: 'app/report.v2.py',
      test: 'app/report.v2.py:1',
      eval: 'app/report.v2.py:1',
      holds: [
        '# Python cannot import this file, because a name in its path has a dot.',
        'spec_from_file_location("ask", "app/report.v2.py")',
        'same answer',
        'prints PASS or FAIL',
        '- run: python -m pytest',
      ],
    },
    {
      file: '.github/scripts/ask.py',
      test: '.github/scripts/ask.py:1',
      eval: '.github/scripts/ask.py:1',
      holds: [
        '# Python cannot import this file, because a name in its path has a dot.',
        'spec_from_file_location("ask", ".github/scripts/ask.py")',
        'same answer',
        'prints PASS or FAIL',
        '- run: python -m pytest',
      ],
    },
    {
      file: 'services/api/app/ask.py',
      project: { 'services/api/pyproject.toml': '[project]\nname = "api"\n' },
      test: 'services/api/tests/test_app_ask_ee470481.py',
      eval: 'services/api/evals/eval_app_ask_ee470481.py',
      holds: [
        '# from app.ask import ask',
        '- run: pip install . pytest # or',
        // Without it, setuptools takes evals/ for a second package and stops.
        '# [tool.setuptools.packages.find]\n# include = ["app*"]\n',
        'pytest\n        working-directory: "services/api"',
        'Run it in services/api with: python -m evals.eval_app_ask_ee470481',
      ],
    },
    {
      // Here pyproject.toml only sets up the tools.
      file: 'app/ask.py',
      project: { 'pyproject.toml': '[tool.ruff]\n', 'requirements.txt': '' },
      test: 'tests/test_app_ask_ee470481.py',
      eval: 'evals/eval_app_ask_ee470481.py',
      holds: ['- run: pip install -r requirements.txt pytest # or'],
    },
  ],
};
