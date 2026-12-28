import { flow, forms, said, samples } from './fixtures/flow-samples';

describe.each([
  ['samples', samples('flow-limit.txt')],
  ['forms', forms('forms-limit.txt')],
])('the limit of the input: the %s', (_, all) => {
  it.each(all)('$file $want $title', (sample) => {
    expect(said(sample)).toBe(sample.want);
    const text = sample.text.replaceAll('\n', '\r\n');
    expect(said({ ...sample, text })).toBe(sample.want);
  });
});

describe('the place to open for the limit', () => {
  const ASK = `from openai import OpenAI
from app.text import prepare
class Asker:
    def ask(self, q: str):
        CHECK
        return OpenAI().responses.create(model="m", input=INPUT)
`;
  const ask = (check: string, input: string) => ({
    file: 'app/ask.py',
    text: ASK.replace('CHECK', check).replace('INPUT', input),
  });
  const LONG = 'if len(q) > 4000: raise ValueError("long")';
  const limit = (state: string, evidence: string) => ({
    'LR7-context-budget': { state, evidence },
  });
  it('is the line of the check, or of the call without one', () => {
    expect(flow(ask(LONG, 'q'))).toMatchObject(
      limit('present', 'app/ask.py:5')
    );
    expect(flow(ask('', 'q'))).toMatchObject(limit('absent', 'app/ask.py:6'));
  });
  it('is the file with a helper that is not seen here', () => {
    const uses = [
      { file: 'app/other.py', text: 'def other(q):\n    return q\n' },
      { file: 'app/text.py', text: 'def prepare(q):\n    return q\n' },
    ];
    expect(flow(ask('', 'prepare(q)'), { uses })).toMatchObject(
      limit('unknown', 'app/text.py')
    );
    expect(flow(ask('', 'prepare(q)'))).toMatchObject(
      limit('unknown', 'app/ask.py:6')
    );
  });
  it('is a caller with a limit, not one that calls something else', () => {
    const web = (call: string) => ({
      callers: [
        {
          file: 'app/web.py',
          text: `def view(req):\n    ${LONG.replace('q', 'req.q')}\n    return ${call}\n`,
        },
      ],
    });
    expect(flow(ask('', 'q'), web('Asker().ask(req.q)'))).toMatchObject(
      limit('unknown', 'app/web.py:3')
    );
    expect(flow(ask('', 'q'), web('answer(req.q)'))).toMatchObject(
      limit('absent', 'app/ask.py:6')
    );
  });
  it('is no other function in the file of a caller', () => {
    const text = `def other(q):\n    return q[:9]\ndef view(req):\n    return Asker().ask(req.q)\n`;
    const callers = [{ file: 'app/web.py', text }];
    expect(flow(ask('', 'q'), { callers })).toMatchObject(
      limit('absent', 'app/ask.py:6')
    );
  });
});
