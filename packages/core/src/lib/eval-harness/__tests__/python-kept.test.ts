/**
 * Evals in Python that keep each answer beside its question, in a dict, an
 * object or a table: what they ask of the answer counts, and what they ask of
 * its neighbours (`c["level"] == "hard"`) says nothing about it.
 *
 * @jest-environment node
 */
import { ONLY_THERE } from '../note';
import { stateOf } from './fixtures/state-of';

const FILE = 'svc/core.py';
const EVAL = 'evals/run.py';
const says = (text: string) =>
  stateOf(
    {
      'pyproject.toml':
        '[project]\nname = "svc"\ndependencies = ["openai", "pandas"]\n',
      'svc/__init__.py': '',
      [FILE]: `from openai import OpenAI
client = OpenAI()
def ask(q):
    return client.responses.create(model="gpt-5.5", input=q)
`,
      [EVAL]: `import json\nimport sys\nfrom svc.core import ask\n${text}\n`,
    },
    FILE,
    'CL-EVAL'
  );
const WEAK = `unknown ${EVAL}: ${ONLY_THERE}`;
const CASES = 'cases = json.load(open("evals/cases.json"))\n';
const KEEPS = 'for case in cases:\n    case["got"] = ask(case["q"])\n';

describe('an answer that is kept beside its question', () => {
  it.each([
    ['for case in cases:\n    case["got"] = ask(case["q"])\n'],
    [
      'for i, case in enumerate(cases, start=1):\n    case["got"] = ask(case["q"])\n',
    ],
    [
      'for case in tqdm(cases, desc="ask"):\n    case["got"] = ask(case["q"])\n',
    ],
    ['for case in cases[:10]:\n    case["got"] = ask(case["q"])\n'],
    [
      'for case in sorted(cases, key=lambda c: c["q"]):\n    case["got"] = ask(case["q"])\n',
    ],
    [
      'for case in (c for c in cases if c["q"]):\n    case["got"] = ask(case["q"])\n',
    ],
    [
      'for i, (case, q) in enumerate(zip(cases, QUESTIONS)):\n    case["got"] = ask(q)\n',
    ],
    [
      'answers = [ask(c["q"]) for c in cases]\nfor row, answer in zip(cases, answers):\n    row["got"] = answer\n',
    ],
    ['for i in range(len(cases)):\n    cases[i]["got"] = ask(cases[i]["q"])\n'],
    ['for case in cases:\n    case["got"], case["ms"] = ask(case["q"]), 1\n'],
    [
      'for case in cases:\n    case["got"] = ""\n    case["got"] += ask(case["q"])\n',
    ],
    ['for case in cases:\n    case.update(got=ask(case["q"]))\n'],
    ['for case in cases:\n    case.setdefault("got", ask(case["q"]))\n'],
    ['for case in cases:\n    case |= {"got": ask(case["q"])}\n'],
    ['[case.update(got=ask(case["q"])) for case in cases]\n'],
    [
      'def run(case):\n    case["got"] = ask(case["q"])\nfor c in cases:\n    run(c)\n',
    ],
    [
      'def run(model, case):\n    case["got"] = ask(case["q"])\nfor c in cases:\n    run(case=c, model="a")\n',
    ],
    [
      'def run(rows):\n    for r in rows:\n        r["got"] = ask(r["q"])\nrun(cases)\n',
    ],
    [
      'def run(case):\n    case["got"] = ask(case["q"])\nwith ThreadPoolExecutor() as pool:\n    list(pool.map(run, cases))\n',
    ],
    ['cases = [{**c, "got": ask(c["q"])} for c in cases]\n'],
    ['cases = [dict(c, got=ask(c["q"])) for c in cases]\n'],
    [
      'def run(c):\n    return {**c, "got": ask(c["q"])}\ncases = list(map(run, cases))\n',
    ],
  ])('by the loop: %s', async (keeps) => {
    const right =
      'failed = [c for c in cases if c["want"] not in c["got"]]\nraise SystemExit(len(failed))';
    const there =
      'failed = [c for c in cases if c["level"] == "hard" and not c["got"]]\nraise SystemExit(len(failed))';
    expect(await says(CASES + keeps + right)).toBe('present');
    expect(await says(CASES + keeps + there)).toBe(WEAK);
  });

  it.each([
    [
      'failed = [c["q"] for c in cases if c["want"] not in c["got"]]\nif failed:\n    print(failed)\n    sys.exit(1)',
    ],
    [
      'hard = [c for c in cases if c["level"] == "hard"]\nsys.exit(sum(c["got"] != c["want"] for c in hard))',
    ],
    [
      'for i, row in enumerate(cases):\n    assert row["want"] in row["got"], i',
    ],
    ['for c, want in zip(cases, WANTS):\n    assert want in c["got"]'],
    [
      'def right(row):\n    return row["want"] in row["got"]\nassert all(right(c) for c in cases)',
    ],
    [
      'def right(want, got, **more):\n    return want in got\nassert all(right(**c) for c in cases)',
    ],
    [
      'def share(rows):\n    return sum(r["want"] in r["got"] for r in rows) / len(rows)\nassert share(cases) > 0.8',
    ],
    ['by = {c["q"]: c["got"] for c in cases}\nassert by["a"] == "Paris"'],
    ['by = {c["q"]: c for c in cases}\nassert by["a"]["got"] == "Paris"'],
    [
      'by = {c["q"]: c for c in cases}\nrow = by["a"]\nassert row["got"] == "Paris"',
    ],
    ['assert cases == json.load(open("evals/want.json"))'],
    ['assert "sorry" not in json.dumps(cases)'],
    [
      'for c in cases:\n    for key, value in c.items():\n        assert value != "sorry"',
    ],
    ['key = "got"\nassert cases[0][key] == "Paris"'],
    ['assert [c.pop("got") for c in cases] == ["Paris"]'],
    [
      'for want, got in [(c["want"], c["got"]) for c in cases]:\n    assert want in got',
    ],
    ['from kit import score\nassert score(cases) > 0.8'],
    [
      'for c in cases:\n    c["ok"] = c["want"] in c["got"]\nassert all(c["ok"] for c in cases)',
    ],
    [
      'answered = [c["q"] for c in cases if c["got"]]\nassert answered == ["a"]',
    ],
    [
      'import pandas as pd\ndf = pd.DataFrame(cases).rename(columns={"got": "answer"})\nassert (df["answer"] == df["want"]).mean() > 0.8',
    ],
    [
      'import pandas as pd\ndf = pd.DataFrame(cases)\ndf.columns = ["a", "b"]\nassert (df["a"] == df["b"]).all()',
    ],
    [
      'import pandas as pd\nwrong = pd.DataFrame(cases).query("got != want")\nassert len(wrong) == 0',
    ],
  ])('is judged: %s', async (text) => {
    expect(await says(CASES + KEEPS + text)).toBe('present');
  });

  it.each([
    [
      'failed = [c["q"] for c in cases if not c["got"]]\nif failed:\n    print(failed)\n    sys.exit(1)',
    ],
    ['failed = [c for c in cases if not c["got"]]\nassert not failed, failed'],
    ['failed = [c["id"] for c in cases if not c["got"]]\nassert failed == []'],
    [
      'failed = [i for i, c in enumerate(cases) if not c["got"]]\nsys.exit(1 if failed else 0)',
    ],
    [
      'failed = [c for c in cases if len(c["got"].strip()) == 0]\nsys.exit(len(failed))',
    ],
    [
      'hard = [c for c in cases if c["level"] == "hard"]\nsys.exit(sum(not c["got"] for c in hard))',
    ],
    [
      'for c in cases:\n    if c["level"] == "easy":\n        continue\n    assert c["got"], c["q"]',
    ],
    ['cases.sort(key=lambda c: c["q"])\nassert all(c["got"] for c in cases)'],
    ['for c in cases:\n    if not c["got"]:\n        raise ValueError(c["q"])'],
    [
      'def there(row):\n    return bool(row["got"])\nassert all(map(there, cases))',
    ],
    [
      'def share(rows):\n    return sum(1 for r in rows if r["got"]) / len(rows)\nassert share(cases) > 0.8',
    ],
    ['by = {c["q"]: c["got"] for c in cases}\nassert all(by.values())'],
    [
      'by = {c["q"]: c for c in cases}\nassert by["a"]["level"] == "hard"\nassert by["a"]["got"]',
    ],
    [
      'for c in cases:\n    c["ok"] = bool(c["got"])\nrate = sum(c["ok"] for c in cases if c["level"] == "hard") / len(cases)\nassert rate > 0.8',
    ],
    ['import pandas as pd\nassert pd.DataFrame(cases)["got"].notna().all()'],
    [
      'import pandas as pd\ndf = pd.DataFrame(cases)\nassert df["got"].isna().sum() == 0',
    ],
  ])('only has to be there: %s', async (text) => {
    expect(await says(CASES + KEEPS + text)).toBe(WEAK);
  });

  it.each([
    [
      'by = {}\nfor c in cases:\n    by[c["id"]] = {"id": c["id"], "level": c["level"], "got": ask(c["q"])}\n',
      'assert all(WANT[i] in r["got"] for i, r in by.items())',
      'assert all(r["got"] for i, r in by.items() if r["level"] == "hard")',
    ],
    [
      'by = {}\nfor c in cases:\n    by.setdefault(c["level"], []).append({"id": c["id"], "level": c["level"], "got": ask(c["q"])})\n',
      'assert all(WANT[r["id"]] in r["got"] for r in by["hard"])',
      'assert all(r["got"] for r in by["hard"] if r["id"] != "x")',
    ],
    [
      'by = defaultdict(list)\nfor c in cases:\n    by[c["level"]].append({"id": c["id"], "level": c["level"], "got": ask(c["q"])})\n',
      'for level, rows in by.items():\n    assert all(WANT[r["id"]] in r["got"] for r in rows)',
      'for level, rows in by.items():\n    assert all(r["got"] for r in rows if r["id"] != "x")',
    ],
    [
      'out = {"answers": [], "n": 0}\nfor c in cases:\n    out["answers"].append(ask(c["q"]))\n    out["n"] += 1\n',
      'assert "Paris" in out["answers"][0]',
      'assert out["n"] == 3 and all(out["answers"])',
    ],
    [
      'for c in cases:\n    c["runs"] = [ask(c["q"]) for _ in range(3)]\n',
      'assert all(c["want"] in got for c in cases for got in c["runs"])',
      'assert all(got for c in cases for got in c["runs"])',
    ],
    [
      'for c in cases:\n    c["result"] = {"text": ask(c["q"]), "ms": 1}\n',
      'assert all(c["want"] in c["result"]["text"] for c in cases)',
      'assert all(c["result"]["text"] and c["result"]["ms"] < 200 for c in cases)',
    ],
    [
      'chat = {"messages": [{"role": "user", "content": "q"}]}\nchat["messages"].append({"role": "assistant", "content": ask("q")})\n',
      'assert "Paris" in chat["messages"][-1]["content"]',
      'assert chat["messages"][-1]["role"] == "assistant"\nassert chat["messages"][-1]["content"]',
    ],
    [
      'data = json.load(open("evals/all.json"))\nfor c in data["cases"]:\n    c["got"] = ask(c["q"])\n',
      'sys.exit(sum(c["want"] not in c["got"] for c in data["cases"]))',
      'sys.exit(sum(not c["got"] for c in data["cases"] if c["level"] == "hard"))',
    ],
    [
      'GOT = "got"\nfor c in cases:\n    c[GOT] = ask(c["q"])\n',
      'assert all(c["want"] in c[GOT] for c in cases)',
      'assert all(c[GOT] for c in cases)',
    ],
    [
      'class Runner:\n    def __init__(self):\n        self.cases = json.load(open("evals/cases.json"))\n    def run(self):\n        for case in self.cases:\n            case["got"] = ask(case["q"])\n    def wrong(self):\n        return [c["id"] for c in self.cases if c["want"] not in c["got"]]\n    def empty(self):\n        return [c["id"] for c in self.cases if not c["got"]]\nrunner = Runner()\nrunner.run()\n',
      'if runner.wrong():\n    sys.exit(1)',
      'if runner.empty():\n    sys.exit(1)',
    ],
    [
      '@dataclass\nclass Result:\n    id: str\n    level: str\n    got: str\nrs = [Result(c["id"], c["level"], ask(c["q"])) for c in cases]\n',
      'assert all(WANT[r.id] in r.got for r in rs)',
      'assert all(r.got for r in rs if r.level == "hard")',
    ],
    [
      '@dataclass\nclass Case:\n    q: str\n    level: str\n    got: str = ""\nrows = [Case(**c) for c in cases]\nfor row in rows:\n    row.got = ask(row.q)\n',
      'assert all(WANT[r.q] in r.got for r in rows)',
      'assert all(r.got for r in rows if r.level == "hard")',
    ],
    [
      'import pandas as pd\ndf = pd.read_csv("evals/cases.csv")\ndf["got"] = df["q"].map(ask)\n',
      'assert (df["got"] == df["want"]).mean() > 0.8',
      'assert (df["got"].str.len() > 0).all()',
    ],
    [
      'import pandas as pd\ndf = pd.read_csv("evals/cases.csv")\ndf["got"] = [ask(q) for q in df["q"]]\n',
      'assert df.apply(lambda r: r["want"] in r["got"], axis=1).all()',
      'assert df.apply(lambda r: bool(r["got"]), axis=1).all()',
    ],
    [
      'import pandas as pd\ndf = pd.read_csv("evals/cases.csv")\ndf = df.assign(got=df["q"].map(ask))\n',
      'assert df["got"].str.contains("Paris").all()',
      'assert (df["got"] != "").all()',
    ],
    [
      'def fill(q, out):\n    out.append(ask(q))\nanswers = []\nfor c in cases:\n    fill(c["q"], answers)\n',
      'assert "Paris" in answers[0]',
      'assert all(answers)',
    ],
  ])('in something else: %s', async (keeps, right, there) => {
    expect(await says(CASES + keeps + right)).toBe('present');
    expect(await says(CASES + keeps + there)).toBe(WEAK);
  });
});

it.each([
  [
    'assert all(map(lambda a: "Paris" in a, answers))',
    'assert all(map(lambda a: len(a) > 0, answers))',
  ],
  [
    'def right(a):\n    return "Paris" in a\nassert all(map(right, answers))',
    'def there(a):\n    return bool(a)\nassert all(map(there, answers))',
  ],
  [
    'def right(want, a):\n    return want in a\nassert all(map(right, WANTS, answers))',
    'def there(want, a):\n    return bool(a)\nassert all(map(there, WANTS, answers))',
  ],
  [
    'assert len(list(filter(lambda a: "Paris" in a, answers))) > 1',
    'assert len(list(filter(None, answers))) == len(answers)',
  ],
  ['assert max(map(len, answers)) < 280', 'assert min(map(len, answers)) > 0'],
  [
    'bad = [i for i, a in enumerate(answers) if "Paris" not in a]\nassert not bad',
    'bad = [i for i, a in enumerate(answers) if not a]\nassert not bad',
  ],
  [
    'bad = [q for q, a in zip(QUESTIONS, answers) if q not in a]\nsys.exit(len(bad))',
    'bad = [q for q, a in zip(QUESTIONS, answers) if not a]\nsys.exit(len(bad))',
  ],
  ['assert answers[0].mentions("Paris")', 'assert answers[0].strip(" \\n")'],
])('each answer of a list: %s', async (right, there) => {
  const all = 'answers = [ask(q) for q in ["a", "b"]]\n';
  expect(await says(all + right)).toBe('present');
  expect(await says(all + there)).toBe(WEAK);
});
