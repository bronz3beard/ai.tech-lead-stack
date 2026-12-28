import type { KitRows } from './rows';

export const python: KitRows = {
  language: 'python',
  file: 'app/ask.py',
  code: `import json
from openai import OpenAI

client = OpenAI(base_url="http://localhost:11434/v1", api_key="ollama")


def ask(prompt):
    # BEFORE
    response = client.responses.create(model="qwen3:8b", input=prompt)
    text = response.output_text
    # AFTER
    data = json.loads(text)
    with open("answer.txt", "w") as file:
        file.write(data["status"])
    return text
`,
  written: {
    'CL-GATE': [
      ['tests/test_ask.py', '# from app.ask import', 'from app.ask import'],
    ],
    'CL-EVAL': [
      ['evals/eval_ask.py', '# from app.ask import', 'from app.ask import'],
    ],
    'CL-TYPE': [
      ['app/ask.py', 'replace_with_your_fields', 'status'],
      ['app/ask.py', '# answer = Answer', 'answer = Answer'],
      ['app/ask.py', '    data = json.loads(text)\n', ''],
      ['app/ask.py', 'data["status"]', 'answer.status'],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      [
        'app/ask.py',
        '            raise NotImplementedError("Not written yet")\n',
        `            response = client.responses.create(model="qwen3:8b", input=prompt)
            text = response.output_text
            json.loads(text)
            break
`,
      ],
      [
        'app/ask.py',
        `
    response = client.responses.create(model="qwen3:8b", input=prompt)
    text = response.output_text
`,
        '\n',
      ],
    ],
  },
  packages: ['pytest', 'pydantic'],
  names: [
    {
      file: 'app/ask.py',
      test: 'tests/test_ask.py',
      eval: 'evals/eval_ask.py',
      holds: [
        '# from app.ask import ask',
        '- run: python -m pytest',
        '# Run it with: python -m evals.eval_ask',
        'open("evals/ask.json"',
      ],
    },
    {
      file: 'src/app/ask.py',
      test: 'tests/test_ask.py',
      eval: 'evals/eval_ask.py',
      holds: [
        '# from app.ask import ask',
        '- run: PYTHONPATH=src python -m pytest',
        'with: PYTHONPATH=src python -m evals.eval_ask',
      ],
    },
    {
      file: 'app/__init__.py',
      test: 'tests/test_app.py',
      eval: 'evals/eval_app.py',
      holds: ['# from app import ask', 'def test_app():'],
    },
    {
      file: 'app/my-ask.py',
      test: 'tests/test_my_ask.py',
      eval: 'evals/eval_my_ask.py',
      holds: [
        'import_module("app.my-ask").ask',
        'def test_my_ask():',
        'open("evals/my-ask.json"',
      ],
    },
    {
      file: 'lambda/ask.py',
      test: 'tests/test_ask.py',
      eval: 'evals/eval_ask.py',
      holds: ['import_module("lambda.ask").ask'],
    },
    {
      file: 'services/api/app/ask.py',
      project: { 'services/api/pyproject.toml': '[project]\nname = "api"\n' },
      test: 'services/api/tests/test_ask.py',
      eval: 'services/api/evals/eval_ask.py',
      holds: [
        '# from app.ask import ask',
        'pytest\n        working-directory: services/api',
        'Run it in services/api with: python -m evals.eval_ask',
      ],
    },
  ],
};
