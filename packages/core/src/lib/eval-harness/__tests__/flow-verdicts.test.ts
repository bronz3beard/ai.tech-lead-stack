import { detectUnparsed } from '../detect-rules';
import { flowVerdicts } from '../flow-verdicts';
import { type Files, graphOf, verdictOf } from './fixtures/graph-of';

/** What is said about the one AI call in `file`: each check → its state and
 * its evidence. */
function answers(files: Files, file: string, unread?: string[]) {
  const texts = Object.entries(files).map(([f, text]) => ({ file: f, text }));
  const { touchpoints } = detectUnparsed({ file, text: files[file] });
  expect(touchpoints).toHaveLength(1);
  return Object.fromEntries(
    flowVerdicts({ touchpoints, texts, unread }).map((v) => [
      v.rung,
      [v.state, ...v.evidence].join(' '),
    ])
  );
}

const LOCAL = 'http://localhost:11434/v1/responses';
/** The languages that `kits.test.ts` has no code for: a call that nothing
 * guards, and one with every check. */
const CALLS: [file: string, bare: string, good: string][] = [
  [
    'Sources/App/Ask.swift',
    `import Foundation

struct Asker {
    func ask(_ q: String) async throws -> String {
        var request = URLRequest(url: URL(string: "${LOCAL}")!)
        request.httpBody = try JSONEncoder().encode(["model": "m", "input": q])
        let (data, _) = try await URLSession.shared.data(for: request)
        let reply = try JSONDecoder().decode(Reply.self, from: data)
        let answer = try JSONSerialization.jsonObject(with: Data(reply.text.utf8))
        return describe(answer)
    }
}
`,
    `import Foundation

let maxTokens = 2000

struct Answer: Decodable { let status: String }

struct Asker {
    func once(_ q: String) async throws -> Answer {
        guard q.count / 4 < maxTokens else { throw AskError.tooLong }
        var request = URLRequest(url: URL(string: "${LOCAL}")!)
        request.httpBody = try JSONEncoder().encode(["model": "m", "input": q])
        let (data, _) = try await URLSession.shared.data(for: request)
        let reply = try JSONDecoder().decode(Reply.self, from: data)
        return try JSONDecoder().decode(Answer.self, from: Data(reply.text.utf8))
    }
    func ask(_ q: String) async throws -> Answer {
        do { return try await once(q) } catch is DecodingError { return try await once(q) }
    }
}
`,
  ],
  [
    'lib/ask.dart',
    `import 'dart:convert';

Future<String> ask(String q) async {
  final res = await http.post(Uri.parse('${LOCAL}'), body: q);
  final reply = jsonDecode(res.body);
  final answer = jsonDecode(reply['output_text']);
  return answer['status'];
}
`,
    `import 'dart:convert';

const maxTokens = 2000;

Future<Answer> once(String q) async {
  if (q.length / 4 > maxTokens) throw ArgumentError();
  final res = await http.post(Uri.parse('${LOCAL}'), body: q);
  final reply = jsonDecode(res.body);
  final answer = jsonDecode(reply['output_text']);
  if (answer['status'] is! String) throw FormatException();
  return Answer(answer);
}

Future<Answer> ask(String q) async {
  try {
    return await once(q);
  } on FormatException catch (_) {
    return await once(q);
  }
}
`,
  ],
  [
    'lib/shop/ask.ex',
    `defmodule Shop.Ask do
  def ask(q) do
    res = Req.post!("${LOCAL}", json: %{input: q})
    reply = Jason.decode!(res.body)
    answer = Jason.decode!(reply["output_text"])
    answer["status"]
  end
end
`,
    `defmodule Shop.Ask do
  @max 2000
  def once(q) do
    if String.length(q) / 4 > @max, do: raise(ArgumentError)
    res = Req.post!("${LOCAL}", json: %{input: q})
    reply = Jason.decode!(res.body)
    answer = Jason.decode!(reply["output_text"])
    unless is_binary(answer["status"]), do: raise(ShapeError)
    answer
  end

  def ask(q) do
    once(q)
  rescue
    ShapeError -> once(q)
  end
end
`,
  ],
];

describe.each(CALLS)('%s', (file, bare, good) => {
  it.each(['CL-TYPE', 'LR7-context-budget', 'LR7-retry'])(
    'has a gap for %s until it is written',
    async (requirement) => {
      expect(await verdictOf({ [file]: bare }, file, requirement)).toBe('gap');
      expect(await verdictOf({ [file]: good }, file, requirement)).toBe('met');
    }
  );
});

const PY = 'app/ask.py';
const ASK = `import json
from openai import OpenAI

client = OpenAI(base_url="http://localhost:11434/v1", api_key="x")


def ask(q):
    res = client.responses.create(model="m", input=q)
    return json.loads(res.output_text)["status"]
`;
/** Its caller gets all of the answer. */
const GIVES_ALL = ASK.replace('["status"]', '');
const NONE = {
  'CL-TYPE': `absent ${PY}:9`,
  'LR7-context-budget': 'absent',
  'LR7-retry': 'absent',
  'LR7-schema-tools': `present ${PY}:8`,
};
const CHECKED = `from app.ask import ask
from pydantic import BaseModel


class Answer(BaseModel):
    status: str


def answer(q):
    return Answer.model_validate(ask(q[:2000]))
`;

it('names the line where a check is missing, once', async () => {
  const { gaps, touchpoints } = await graphOf({ [PY]: ASK });
  const [{ id }] = touchpoints;
  expect(
    gaps
      .filter((g) => /TYPE|LR7/.test(g.requirement))
      .map((g) => [g.touchpointId, g.requirement, g.evidence])
  ).toEqual([
    [id, 'CL-TYPE', [`${PY}:8`, `${PY}:9`]],
    [id, 'LR7-context-budget', [`${PY}:8`]],
    [id, 'LR7-retry', [`${PY}:8`]],
  ]);
});

it('gives a check that was found the file it is in', async () => {
  const code = ASK.replace(
    'def ask',
    'class Answer(BaseModel):\n    status: str\n\n\ndef ask'
  ).replace(/json\.loads.*/, 'Answer.model_validate_json(res.output_text)');
  const { controls } = await graphOf({ [PY]: code });
  expect(controls).toMatchObject([
    { rung: 'CL-TYPE', file: PY, evidence: `${PY}:13` },
  ]);
});

describe('the files that may call the function', () => {
  it('may hold the check', () => {
    const got = answers({ [PY]: GIVES_ALL, 'app/api.py': CHECKED }, PY);
    expect(got).toMatchObject({
      'CL-TYPE': 'unknown app/api.py:10',
      'LR7-context-budget': 'unknown app/api.py:10',
    });
  });

  it('leave a gap when they check nothing', () => {
    const api = 'from app.ask import ask\n\n\ndef api(q):\n    save(ask(q))\n';
    expect(answers({ [PY]: ASK, 'app/api.py': api }, PY)).toMatchObject({
      'LR7-context-budget': 'absent',
      'LR7-retry': 'absent',
    });
  });

  it('are followed through others', () => {
    const files = {
      [PY]: GIVES_ALL,
      'app/a.py': 'def through(q):\n    return ask(q)\n',
      'app/b.py': CHECKED.replaceAll('ask', 'through'),
    };
    expect(answers(files, PY)['CL-TYPE']).toBe('unknown app/b.py:10');
  });

  it('are no evals, and none in another language', () => {
    const files = {
      [PY]: ASK,
      'evals/answers.py': CHECKED,
      'lib/ask.rb': 'def answer(q)\n  Answer.new(ask(q[0, 2000]))\nend\n',
      'notes.py': '# ask(q) gives a dict\n',
    };
    expect(answers(files, PY)).toEqual(NONE);
  });

  it('may be one that could not be read', () => {
    const got = (unread: string) =>
      answers({ [PY]: ASK }, PY, [unread])['LR7-context-budget'];
    expect(got('app/big.py')).toBe('unknown app/big.py');
    expect(got('app/big.rb')).toBe('absent');
    expect(got('evals/big.py')).toBe('absent');
  });

  it.each([
    ['run = getattr(tools, "ask")\n', 1],
    ['\napp.send_task("app.ask.ask", [q])\n', 2],
    ['reply = {"ask": 1}\n', 0],
    ['print(reply["ask"])\n', 0],
    ['client.post("/ask")\n', 0],
    ['log("what to ask")\n', 0],
  ])('may name it in a text: %s', (text, line) => {
    const file = 'app/other.py';
    const retry = (files: Files) => answers(files, PY)['LR7-retry'];
    expect(retry({ [PY]: ASK, [file]: text })).toBe(
      line ? `unknown ${file}:${line}` : 'absent'
    );
    expect(retry({ [PY]: ASK + text })).toBe(
      line ? `unknown ${PY}:${9 + line}` : 'absent'
    );
  });
});

it('does not take the tests in a file of Rust for its callers', () => {
  const file = 'src/ask.rs';
  const code = `use async_openai::Client;

pub async fn ask(c: &Client, q: &str) -> Result<String, Error> {
    let req = CreateResponseArgs::default().model("m").input(q).build()?;
    let res = c.responses().create(req).await?;
    let answer: Value = serde_json::from_str(&res.output_text())?;
    Ok(answer["status"].to_string())
}
`;
  const tests = `
#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn asks() {
        assert_eq!(ask(&fake(), "q").await.unwrap().len(), 2);
    }
}
`;
  const got = answers({ [file]: code + tests }, file);
  expect(got).toMatchObject({
    'CL-TYPE': `absent ${file}:6`,
    'LR7-context-budget': 'absent',
  });
});

it('says nothing definite about the answer of an embedding', () => {
  const code = ASK.replace('responses', 'embeddings');
  const got = answers({ [PY]: code }, PY);
  expect(got['LR7-context-budget']).toBe('absent');
  expect(got['CL-TYPE'] ?? 'unknown').toMatch(/^unknown/);
  expect(got['LR7-retry'] ?? 'unknown').toMatch(/^unknown/);
});

it('says nothing about a prompt, or a call in a parsed file', () => {
  const texts = [{ file: 'a.ts', text: 'ask()' }];
  const at = { id: 'a', line: 1, callee: 'ask' };
  expect(
    flowVerdicts({
      touchpoints: [
        { ...at, file: 'a.ts', class: 'text-generation' },
        { ...at, file: 'prompts/a.py', class: 'prompt' },
      ],
      texts,
    })
  ).toEqual([]);
});
