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
  it('is the file that declares its type', () => {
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
  });
});

describe('a file with many types', () => {
  it('is read once for all of them', () => {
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
    expect((user + system) / 1_000).toBeLessThan(2_000);
  });
});
