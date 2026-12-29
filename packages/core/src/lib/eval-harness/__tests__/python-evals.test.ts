import { type Files } from './fixtures/graph-of';
import { plainStateOf as stateOf } from './fixtures/state-of';

const FILE = 'app/ask.py';
const REPO = {
  'app/__init__.py': '',
  [FILE]:
    'import json\nfrom openai import OpenAI\n\ndef ask(q):\n    res = client.responses.create(model="m", input=q)\n    return json.loads(res.output_text)["status"]\n',
};
const evalState = (files: Files) =>
  stateOf({ ...REPO, ...files }, FILE, 'CL-EVAL');
const USE = 'from app.ask import ask\n';

it.each([
  ['a script', 'evals/answers.py', `${USE}assert ask("q") == "a"\n`],
  [
    'a program',
    'evals/run.py',
    `${USE}def main():\n    assert ask("q") == "a"\n\nif __name__ == "__main__":\n    main()\n`,
  ],
  [
    'a test',
    'evals/test_answers.py',
    `${USE}def test_a():\n    assert ask("q") == "a"\n`,
  ],
  [
    'a script with a long signature before its call',
    'evals/run.py',
    `${USE}def total(\n    a: int,\n) -> int:\n    return a\n\nassert ask("q") == "a"\n`,
  ],
  [
    'a loop over cases',
    'evals/answers.py',
    `${USE}for q in cases:\n    assert ask(q) == "a"\n`,
  ],
  [
    'a program that a library starts',
    'evals/run.py',
    `${USE}def main():\n    assert ask("q") == "a"\n\nif __name__ == "__main__":\n    fire.Fire(main)\n`,
  ],
])('confirms %s that runs the call', async (_, file, text) => {
  expect(await evalState({ [file]: text })).toBe('present');
});
it.each([
  [
    'an eval of something else',
    'evals/answers.py',
    'import json\njson.loads("1")\n',
  ],
  [
    'product code with such a name',
    'app/eval.py',
    `${USE}def check():\n    return ask("q")\n`,
  ],
  ['data', 'evals/ask.json', '[]'],
  [
    'a task with a signature over many lines',
    'evals/tasks.py',
    `${USE}@shared_task\ndef score(\n    employee_id: int,\n) -> str:\n    return ask(f"{employee_id}")\n`,
  ],
  [
    'a task with a text over many lines',
    'evals/tasks.py',
    `${USE}def score(employee_id):\n    prompt = f"""\nRate {employee_id}.\n"""\n    return ask(prompt)\n`,
  ],
  [
    'a task of a product that has evaluations',
    'evaluation/tasks.py',
    `${USE}assert ask("q") == "a"\n`,
  ],
  [
    'a script named evaluate',
    'scripts/evaluate.py',
    `${USE}assert ask("q") == "a"\n`,
  ],
  [
    'a server',
    'evals/app.py',
    `${USE}app = FastAPI()\n\n@app.post("/v1")\ndef score(q):\n    return ask(q)\n\nif __name__ == "__main__":\n    uvicorn.run(app)\n`,
  ],
  [
    'a helper with a logger',
    'evals/helpers.py',
    `import logging\n${USE}log = logging.getLogger(__name__)\n\ndef run_case(case):\n    return ask(case)\n`,
  ],
  [
    'a task with a logger',
    'app/eval/tasks.py',
    `import logging\n${USE}log = logging.getLogger(__name__)\n\n@shared_task\ndef grade(id):\n    ask(id)\n`,
  ],
  [
    'a file of routes',
    'app/eval/routes.py',
    `${USE}bp = Blueprint("eval", __name__)\n\n@bp.post("/a")\ndef answer():\n    return ask("x")\n`,
  ],
])('does not take %s for one', async (_, file, text) => {
  expect(await evalState({ [file]: text })).toBe(`unknown ${file}`);
});
it('does not take a script that the product uses for one', async () => {
  const files = {
    'app/eval.py': `${USE}def check():\n    return ask("q")\n\nassert check() == "a"\n`,
    'app/web.py': 'from app.eval import check\ncheck()\n',
  };
  expect(await evalState(files)).toBe('unknown app/eval.py');
});
it('does not take the views of a product for one, nor the file that names them', async () => {
  const files = {
    'app/eval/__init__.py': '',
    'app/eval/views.py': `${USE}def answer(request):\n    return ask(request.GET["q"])\n`,
    'app/eval/urls.py':
      'from django.urls import path\nfrom . import views\n\nurlpatterns = [path("a/", views.answer)]\n',
  };
  expect(await evalState(files)).toBe(
    'unknown app/eval/__init__.py app/eval/urls.py app/eval/views.py'
  );
});
it('finds that there is none', async () => {
  expect(await evalState({})).toBe('gap');
});
