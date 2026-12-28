import { flow, forms, said, samples } from './fixtures/flow-samples';

describe.each([
  ['samples', samples('flow-retry.txt')],
  ['forms', forms('forms-retry.txt')],
])('the second try: the %s', (_, all) => {
  it.each(all)('$file $want $title', (sample) => {
    expect(said(sample)).toBe(sample.want);
    const text = sample.text.replaceAll('\n', '\r\n');
    expect(said({ ...sample, text })).toBe(sample.want);
  });
});

describe('the place to open for the second try', () => {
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
  const web = (text: string) => ({ callers: [{ file: 'app/web.py', text }] });
  it('is a caller that asks again, not one that asks once', () => {
    const again = web(
      'def view(req):\n    for attempt in range(3):\n        try:\n            return Asker().ask(req.q)["status"]\n        except (KeyError, ValueError):\n            continue\n'
    );
    expect(flow(ask, again)).toMatchObject({
      'LR7-retry': { state: 'unknown', evidence: 'app/web.py:4' },
    });
    const once = web('def view(req):\n    return Asker().ask(req.q)\n');
    expect(flow(ask, once)).toMatchObject({
      'LR7-retry': { state: 'absent', evidence: 'app/ask.py:5' },
    });
  });
  it('is nowhere for a text that a caller only shows', () => {
    const text = ask.text.replace('json.loads(res.output_text)', () => 'res');
    const once = web('def view(req):\n    return Asker().ask(req.q)\n');
    const found = flow({ file: 'app/ask.py', text }, once);
    expect('CL-TYPE' in found).toBe(true);
    expect('LR7-retry' in found).toBe(false);
  });
});
