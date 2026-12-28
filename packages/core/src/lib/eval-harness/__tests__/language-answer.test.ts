import { flowOf } from '../language-flow';
import { flow, forms, said, samples } from './fixtures/flow-samples';

describe.each([
  ['samples', samples('flow-type.txt')],
  ['forms', forms('forms-type.txt')],
])('the check of the answer: the %s', (_, all) => {
  it.each(all)('$file $want $title', (sample) => {
    expect(said(sample)).toBe(sample.want);
    const text = sample.text.replaceAll('\n', '\r\n');
    expect(said({ ...sample, text })).toBe(sample.want);
  });
});

describe('the place to open for the answer', () => {
  const ask = {
    file: 'app/ask.py',
    text: `import json
from openai import OpenAI
class Asker:
    def ask(self, q):
        res = OpenAI().responses.create(model="m", input=q)
        return json.loads(res.output_text)
`,
  };
  const web = (body: string) => ({
    callers: [
      {
        file: 'app/web.py',
        text: `def view(req):\n    answer = Asker().ask(req.q)\n${body}`,
      },
    ],
  });
  it('is a caller that checks it, not one that only uses it', () => {
    const checks = web(
      '    if "status" not in answer:\n        raise ValueError("shape")\n    return answer["status"]\n'
    );
    expect(flow(ask, checks)).toMatchObject({
      'CL-TYPE': { state: 'unknown', evidence: 'app/web.py:2' },
    });
    expect(flow(ask, web('    return answer["status"]\n'))).toMatchObject({
      'CL-TYPE': { state: 'absent', evidence: 'app/ask.py:6' },
    });
  });
  it.each([
    ['a read', 'one = json.loads(text)', 'two = json.loads(text)', 'absent'],
    ['a check', 'data = first(text)', 'data = second(text)', 'unknown'],
    [
      'a look',
      'data = json.loads(text)\n        first(data)',
      'second(data)',
      'unknown',
    ],
    [
      'a proof',
      'one = Answer.model_validate_json(text)',
      'two = Answer.model_validate_json(text)',
      'present',
    ],
  ])('is the first of two: %s', (_, one, two, state) => {
    const text = `from openai import OpenAI
class Answer(BaseModel):
    status: str
def ask(q):
        text = OpenAI().responses.create(model="m", input=q).output_text
        ${one}
        ${two}
        return "ok"
`;
    const first = one.split('\n').length + 5;
    expect(flow({ file: 'a.py', text })).toMatchObject({
      'CL-TYPE': { state, evidence: `a.py:${first}` },
    });
  });
  it('is the function that gets the text', () => {
    const text = ask.text.replace('json.loads(', () => 'readAnswer(');
    const uses = [
      { file: 'app/other.py', text: 'def other(t):\n    return t\n' },
      { file: 'app/read.py', text: 'def readAnswer(t):\n    return t\n' },
    ];
    expect(flow({ file: 'app/ask.py', text }, { uses })).toMatchObject({
      'CL-TYPE': { state: 'unknown', evidence: 'app/read.py' },
    });
  });
  it('is the read into a type, and says why that proves nothing', () => {
    const text = `import com.openai.client.OpenAIClient;
class Asker {
  Answer ask(String q) throws Exception {
    var res = client.responses().create(ResponseCreateParams.builder().input(q).build());
    return mapper.readValue(res.outputText(), Answer.class);
  }
}
`;
    const found = flow({ file: 'src/Asker.java', text });
    expect(found).toMatchObject({
      'CL-TYPE': { state: 'unknown', evidence: 'src/Asker.java:5' },
    });
    const own = text.replace(
      'class',
      () => 'record Answer(String status) {}\nclass'
    );
    expect(flow({ file: 'src/Asker.java', text: own })).toMatchObject({
      'CL-TYPE': {
        state: 'absent',
        evidence:
          'src/Asker.java:6, Answer accepts an answer without its fields',
      },
    });
  });
});

describe('two readers of one type', () => {
  it('are told apart', () => {
    const text = `import com.openai.client.OpenAIClient
@Serializable
data class Answer(val count: Int)
fun one(c: OpenAIClient, q: String): Answer {
  val res = c.responses().create(ResponseCreateParams.builder().input(q).build())
  return mapper.readValue(res.outputText(), Answer::class.java)
}
fun two(c: OpenAIClient, q: String): Answer {
  val res = c.responses().create(ResponseCreateParams.builder().input(q).build())
  return Json.decodeFromString<Answer>(res.outputText())
}
`;
    const source = { file: 'Ask.kt', text };
    const typeAt = (line: number) =>
      flowOf({ source, line, callee: 'responses.create' })['CL-TYPE']?.state;
    // Jackson makes a 0 of a number that is missing.
    expect([typeAt(5), typeAt(9)]).toEqual(['absent', 'present']);
  });
});

describe('a file with many types', () => {
  /** Eight times what it takes on a fast computer: those that run the tests
   * are much slower. */
  const MOST = 8_000;
  const TIMEOUT = 40_000;
  it(
    'is read once for all of them',
    () => {
      const one = `record AnswerN(String status) {}
class AskerN {
  AnswerN askN(String q) {
    AnswerN a = mapper.readValue(client.responses().create(q).outputText(), AnswerN.class);
    if (!validator.validate(a).isEmpty()) throw new BadShape();
    return a;
  }
}
`;
      const count = 2_500;
      const text = Array.from({ length: count }, (_, n) =>
        one.replaceAll('N', String(n))
      ).join('');
      const source = { file: 'A.java', text };
      const started = process.threadCpuUsage();
      for (let n = 0; n < count; n++)
        flowOf({ source, line: 8 * n + 4, callee: 'responses.create' });
      const { user, system } = process.threadCpuUsage(started);
      expect((user + system) / 1_000).toBeLessThan(MOST);
    },
    TIMEOUT
  );
  const one = `def askN(q):
    data = json.loads(OpenAI().responses.create(input=q).output_text)
    READ
    return data
`;
  const LONG_TYPE = `class Answer(BaseModel):\n${'    name: str = ""\n'.repeat(20_000)}`;
  const LONG_CHAIN = Array.from(
    { length: 2_000 },
    (_, n) => `S${n} = {"properties": S${n + 1}}\n`
  ).join('');
  it.each([
    ['a long type', LONG_TYPE, 'answer = Answer(**data)'],
    ['a long chain of rules', LONG_CHAIN, 'jsonschema.validate(data, S0)'],
  ])(
    'may read %s in many places',
    (_, start, reads) => {
      const count = 2_000;
      const asks = Array.from({ length: count }, (__, n) =>
        one.replace('N', String(n)).replace('READ', () => reads)
      ).join('');
      const text = `import jsonschema\n${start}${asks}`;
      const first = text.split('\n').findIndex((l) => l.startsWith('def ask0'));
      const source = { file: 'a.py', text };
      const started = process.threadCpuUsage();
      for (let n = 0; n < count; n++)
        flowOf({ source, line: first + 4 * n + 2, callee: 'responses.create' });
      const { user, system } = process.threadCpuUsage(started);
      expect((user + system) / 1_000).toBeLessThan(MOST);
    },
    TIMEOUT
  );
});
