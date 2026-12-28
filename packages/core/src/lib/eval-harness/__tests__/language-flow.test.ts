import { type FlowQuery, flowOf } from '../language-flow';
import { flow, said, samples } from './fixtures/flow-samples';

const ASK = `from openai import OpenAI
def ask(q):
    return OpenAI().responses.create(model="m", input=q, tools=TOOLS)
`;

describe.each(['flow-scripts.txt', 'flow-typed.txt', 'flow-aimed.txt'])(
  '%s',
  (name) => {
    it.each(samples(name))('$file $want $title', (sample) => {
      expect(said(sample)).toBe(sample.want);
    });
  }
);

describe('flowOf', () => {
  it('names the line of the call', () => {
    expect(flow({ file: 'app/ask.py', text: ASK })).toMatchObject({
      'LR7-schema-tools': { state: 'present', evidence: 'app/ask.py:3' },
    });
  });
  it('says nothing about a language with other rules, or no call', () => {
    const text = 'def ask(q: String) = openai.responses.create(q)\n';
    const query = { line: 1, callee: 'responses.create' };
    expect(flowOf({ ...query, source: { file: 'A.scala', text } })).toEqual({});
    expect(flowOf({ ...query, source: { file: 'a.py', text: '' } })).toEqual(
      {}
    );
  });
  it('cannot tell when the call is not in its line', () => {
    const source = { file: 'app/ask.py', text: `${ASK}\n${ASK}` };
    const found = flowOf({ source, line: 2, callee: 'responses.create' });
    expect(new Set(Object.values(found).map((f) => f.state))).toEqual(
      new Set(['unknown'])
    );
  });
  it('reads callers in any language', () => {
    const callers = [{ file: 'web/View.scala', text: 'def view = ask(q)\n' }];
    expect(flow({ file: 'app/ask.py', text: ASK }, { callers })).toMatchObject({
      'LR7-context-budget': { state: 'absent', evidence: 'app/ask.py:3' },
    });
  });
  it('cannot tell for a function that is too long to read', () => {
    for (const long of [
      '    note()\n'.repeat(1_000),
      `    ${'n + '.repeat(6_000)}n\n`,
    ]) {
      const text = ASK.replace('    return', () => `${long}    return`);
      const found = Object.values(flow({ file: 'app/ask.py', text }));
      expect(found.length).toBeGreaterThan(0);
      expect(new Set(found.map((f) => f.state))).toEqual(new Set(['unknown']));
    }
  });
  it('cannot tell for a function with parts for some builds only', () => {
    const cs = `class A {
  Task<ChatCompletion> Ask(ChatClient client, string q) {
#if DEBUG
    q = Cut(q);
#endif
    return client.CompleteChatAsync(q);
  }
}
`;
    const line = 6;
    const source = { file: 'A.cs', text: cs };
    const found = flowOf({ source, line, callee: 'CompleteChatAsync' });
    expect(new Set(Object.values(found).map((f) => f.state))).toEqual(
      new Set(['unknown'])
    );
  });
});

/** Eight times what the slowest of these takes on a fast computer: those that
 * run the tests are much slower. */
const MOST = 8_000;
const TIMEOUT = 40_000;

/** The processor time of one answer, in milliseconds. */
function timeOf(...queries: FlowQuery[]): number {
  const started = process.threadCpuUsage();
  for (const q of queries) flowOf(q);
  const { user, system } = process.threadCpuUsage(started);
  return (user + system) / 1_000;
}

const ask = (file: string, text: string): FlowQuery => ({
  source: { file, text },
  line: text.split('\n').findIndex((l) => l.includes('create(')) + 1,
  callee: 'responses.create',
});
/** The call, then the hostile text, in the same function. */
const HOSTILE: [string, string][] = [
  ['a.go', 'func Ask(q string) {\n\tres := c.responses.create(q)\n'],
  ['a.py', 'def ask(q):\n    res = c.responses.create(input=q)\n'],
  ['a.rb', 'def ask(q)\n  res = c.responses.create(input: q)\n'],
  ['a.php', '<?php\nfunction ask($q) {\n  $res = $c->responses->create($q);\n'],
  ['A.java', 'class A { void ask(String q) {\n  c.responses.create(q);\n'],
];
describe.each(HOSTILE)('a hostile 1 MB %s', (file, start) => {
  const PARTS = [
    ...['\n', '  \n', 'a ', '"', '(', '{\n', 'if (a > 3) {\n'],
    ...['def a(a)\n', 'x = f(x)\n'],
  ];
  it.each(PARTS)(
    '%j ends in time',
    (part) => {
      const text = start + part.repeat(1_000_000 / part.length);
      expect(timeOf(ask(file, text))).toBeLessThan(MOST);
    },
    TIMEOUT
  );
});

const CALLS: [string, string][] = [
  ...HOSTILE,
  ['a.kt', 'fun ask(q: String) {\n  val res = c.responses.create(q)\n'],
  [
    'a.cs',
    'class A { void Ask(string q) {\n  var res = c.responses.create(q);\n',
  ],
  ['a.rs', 'fn ask(q: &str) {\n    let res = c.responses.create(q);\n'],
  ['a.swift', 'func ask(_ q: String) {\n  let res = c.responses.create(q)\n'],
  ['a.dart', 'void ask(String q) {\n  var res = c.responses.create(q);\n'],
  ['a.ex', 'def ask(q) do\n  res = c.responses.create(q)\n'],
];
describe.each(CALLS)('a very long text in %s', (file, start) => {
  it.each([
    ['a text of 100 KB', `x = "${'word '.repeat(20_000)}"`],
    ['a word of 100 KB', `x = ${'a'.repeat(100_000)}`],
    ['200,000 line ends', `x = a${'\n'.repeat(200_000)}b`],
    ['200,000 blanks', `x = a${' '.repeat(200_000)}b`],
    ['blanks after a word', `for a${' '.repeat(200_000)}b`],
    ['50,000 members', `x = ${'a.'.repeat(50_000)}a`],
    ['30,000 calls in calls', `x = ${'a('.repeat(30_000)}`],
  ])(
    '%s ends in time',
    (_, long) => {
      const own = ask(file, `${start}  ${long}\n`);
      const above = ask(file, `${long}\n${start}`);
      expect(timeOf(own, above)).toBeLessThan(MOST);
    },
    TIMEOUT
  );
});

describe('a large file', () => {
  it(
    'is read once for its 10,000 calls',
    () => {
      const one = `def ask_N(q):
    res = c.responses.create(input=RULES + q)
    return json.loads(res.output_text)["status"]
`;
      const count = 10_000;
      const all = Array.from({ length: count }, (_, n) =>
        one.replace('N', String(n))
      );
      const text = `${all.join('')}RULES = "Be brief."\n`;
      const source = { file: 'a.py', text };
      const callee = 'responses.create';
      const queries = Array.from({ length: count }, (_, n) => ({
        ...{ source, line: 3 * n + 2, callee },
      }));
      expect(timeOf(...queries)).toBeLessThan(MOST);
      // What it says does not hang on the size of the file.
      expect(flowOf(queries[count - 1])).toMatchObject({
        'LR7-context-budget': { state: 'absent', evidence: 'a.py:29999' },
      });
    },
    TIMEOUT
  );
  it(
    'may hold very long words',
    () => {
      const count = 30;
      const one = `def ask(q):
    if len(q) > MAX:
        raise TooLong()
    x = f(${'a'.repeat(19_000)})
    return c.responses.create(input=x + q)
`;
      const text = `${one.repeat(count)}f(${'a'.repeat(200_000)})\n`;
      const source = { file: 'a.py', text };
      const callee = 'responses.create';
      const queries = Array.from({ length: count }, (_, n) => ({
        ...{ source, line: 5 * n + 5, callee },
      }));
      expect(timeOf(...queries)).toBeLessThan(MOST);
    },
    TIMEOUT
  );
  it(
    'may hold functions that call each other many times',
    () => {
      const chain = Array.from(
        { length: 60 },
        (_, n) => `def f${n}(q):\n    return f${n + 1}(q) + f${n + 1}(q)\n`
      ).join('');
      const again = 'def ask(q):\n    return ask(q)\n'.repeat(60);
      const text = `${chain}def ask(q):
    res = c.responses.create(input=f0(q))
    return json.loads(res.output_text)["status"]
${again}`;
      const line = 122;
      const source = { file: 'a.py', text };
      expect(timeOf({ source, line, callee: 'responses.create' })).toBeLessThan(
        MOST
      );
    },
    TIMEOUT
  );
  it(
    'may set a text from the two before it, many times',
    () => {
      const sums = Array.from(
        { length: 60 },
        (_, n) => `    x${n + 2} = x${n + 1} + x${n}\n`
      ).join('');
      const text = `def ask(x0: str, x1: str):
${sums}    return c.responses.create(input=x61)
`;
      const source = { file: 'a.py', text };
      const callee = 'responses.create';
      expect(timeOf({ source, line: 62, callee })).toBeLessThan(MOST);
    },
    TIMEOUT
  );
});
