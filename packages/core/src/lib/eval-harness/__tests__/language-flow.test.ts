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
  it('cannot tell when a caller has other rules', () => {
    const callers = [{ file: 'web/View.scala', text: 'def view = ask(q)\n' }];
    expect(flow({ file: 'app/ask.py', text: ASK }, { callers })).toMatchObject({
      'LR7-context-budget': { state: 'unknown', evidence: 'web/View.scala' },
      'LR7-schema-tools': { state: 'present' },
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

/** A call in `app/ask.py`, whose answer goes on as data. */
const DATA = `import json
from openai import OpenAI
def ask(q):
    res = OpenAI().responses.create(model="m", input=q)
    return json.loads(res.output_text)
`;
const LONG = '    if len(q) > 4000:\n        raise TooLong()\n';
const AGAIN = `    for _ in range(3):
        try:
            return first(q)
        except ValueError:
            continue
`;
const CHECKS = `    data = first(q)
    if "status" not in data:
        raise BadShape()
    return data
`;
/** `first` calls `ask`, and `view` calls `first`. */
const FIRST = 'def first(q):\n    return ask(q)\n';
const view = (body: string) => `def view(q):\n${body}`;
const SENT = '    return first(q)\n';

describe('the functions above the one with the call', () => {
  /** The files that name a function. */
  const naming = (texts: Record<string, string>) => (name: string) => ({
    files: Object.entries(texts)
      .map(([file, text]) => ({ file, text }))
      .filter((f) => new RegExp(`\\b${name}\\b`).test(f.text)),
  });
  const above = (texts: Record<string, string>, unclear?: [string, string]) => {
    const { 'app/ask.py': text = DATA, ...others } = texts;
    const callersOf = (name: string) => ({
      ...naming(others)(name),
      unclear: unclear?.[0] === name ? unclear[1] : undefined,
    });
    return flow({ file: 'app/ask.py', text }, { callersOf });
  };
  it.each([
    ['LR7-context-budget', LONG + SENT, 'app/web.py:4'],
    ['LR7-retry', AGAIN, 'app/web.py:4'],
    ['CL-TYPE', CHECKS, 'app/web.py:2'],
  ] as const)('may do the work of %s two calls away', (check, body, place) => {
    const files = { 'app/first.py': FIRST, 'app/web.py': view(body) };
    expect(above(files)[check]).toEqual({ state: 'unknown', evidence: place });
    const own = above({ 'app/ask.py': DATA + FIRST + view(body) });
    expect(own[check]?.state).toBe('unknown');
    const none = { ...files, 'app/web.py': view(SENT) };
    expect(above(none)[check]?.state).toBe('absent');
  });
  it('may be called where nobody can tell', () => {
    const files = { 'app/first.py': FIRST, 'app/web.py': view(SENT) };
    const evidence = 'app/broken.py';
    expect(above(files, ['view', evidence])).toMatchObject({
      'CL-TYPE': { state: 'unknown', evidence },
      'LR7-context-budget': { state: 'unknown', evidence },
      'LR7-retry': { state: 'unknown', evidence },
      'LR7-schema-tools': { state: 'present' },
    });
    expect(above(files, ['other', evidence])['CL-TYPE']?.state).toBe('absent');
  });
  it('do not matter for an answer that does not leave', () => {
    const text = DATA.replace(/return (.*)\n$/, 'save($1["status"])\n');
    const found = above({ 'app/ask.py': text }, ['ask', 'app/broken.py']);
    expect(found['CL-TYPE']?.state).toBe('absent');
    expect(found['LR7-context-budget']?.state).toBe('unknown');
  });
  it('are too many to follow', () => {
    const chain = (count: number) =>
      Array.from({ length: count }, (_, n) =>
        `def f${n + 1}(q):\n    return f${n}(q)\n`.replace('f0', 'ask')
      ).join('');
    const state = (count: number) =>
      above({ 'app/ask.py': DATA + chain(count) })['LR7-context-budget']?.state;
    expect([state(30), state(60)]).toEqual(['absent', 'unknown']);
  });

  it.each([
    ['another name', 'from app.ask import ask as go\n', 1],
    ['another name in a list', 'from app.ask import (ask as go, stop)\n', 1],
    ['a variable', 'go = ask\n', 1],
    ['a table', 'TOOLS = {"ask": ask}\n', 1],
    ['a function that calls it', 'def all(qs):\n    pool.map(ask, qs)\n', 2],
    ['a mark that wraps it', 'def make():\n    ask = guarded(ask)\n', 2],
    ['a member', 'def make(asker):\n    return asker.ask\n', 2],
  ])('may be reached by %s', (_, text, line) => {
    expect(above({ 'app/web.py': text })['LR7-context-budget']).toEqual({
      state: 'unknown',
      evidence: `app/web.py:${line}`,
    });
  });
  it.each([
    ['its import', 'from app.ask import ask\n'],
    ['the import of its file', 'import app.ask as model\n'],
    ['an argument of that name', 'def a(b):\n    show(ask=b)\n'],
    ['a variable of that name', 'def a(b):\n    ask = b + 1\n    show(ask)\n'],
    ['a parameter of that name', 'def a(ask):\n    show(ask)\n'],
    ['another function of that name', 'def ask(b):\n    show(b)\n'],
  ])('are not reached by %s', (_, text) => {
    const found = above({ 'app/web.py': text });
    expect(found['LR7-context-budget']?.state).toBe('absent');
  });

  it.each([
    ['a part of a request', 'def view(body: Body):\n    return ask(body.q)\n'],
    ['what another file makes', 'def view(q):\n    return ask(fit(q))\n'],
    ['a cut text', 'def view(q):\n    return ask(q[:4000])\n'],
    ['a written text', 'def view():\n    return ask("Say hello.")\n'],
  ])('may give it a short text: %s', (_, text) => {
    expect(above({ 'app/web.py': text })['LR7-context-budget']).toEqual({
      state: 'unknown',
      evidence: 'app/web.py:2',
    });
  });

  it.each([
    [
      'Python',
      'app/ask.py',
      DATA.replace('def ask(q)', 'def __call__(self, q)').replace(
        /(def[^]*)/,
        (body) => `class Asker:\n${body.replace(/^/gm, '    ').trimEnd()}\n`
      ),
      { 'app/web.py': 'asker = Asker()\n' },
      'app/web.py:1',
    ],
    [
      'Ruby',
      'app/jobs/ask_job.rb',
      'require "openai"\nclass AskJob\n  def perform(q)\n    client.responses.create(model: "m", input: q)\n  end\nend\n',
      { 'app/web.rb': 'def create\n  AskJob.perform_later(params[:q])\nend\n' },
      'app/web.rb:2',
    ],
  ])('may be called by the name of its type in %s', (...row) => {
    const [, file, text, others, evidence] = row;
    const check = 'LR7-context-budget';
    const callersOf = naming(others);
    expect(flow({ file, text }, { callersOf })[check]).toEqual({
      state: 'unknown',
      evidence,
    });
    expect(flow({ file, text })[check]?.state).toBe('absent');
  });

  it.each([
    [
      'Elixir, with a sign in its name',
      'lib/ask.ex',
      'defmodule Ask do\n  def ask!(q) do\n    Req.post!("https://api.openai.com/v1/responses", json: %{model: "m", input: q})\n  end\n\n  def view(q) do\n    if String.length(q) > 4000, do: raise("long")\n    ask!(q)\n  end\nend\n',
    ],
    [
      'Python, in a variable',
      'app/ask.py',
      'from openai import OpenAI\nask = lambda q: OpenAI().responses.create(model="m", input=q)\n',
    ],
    [
      'Go, in a variable',
      'ask.go',
      'package ask\n\nimport "github.com/openai/openai-go"\n\nfunc New(c openai.Client) func(q string) error {\n\treturn func(q string) error {\n\t\t_, err := c.Responses.New(context.Background(), responses.ResponseNewParams{Model: "m", Input: q})\n\t\treturn err\n\t}\n}\n',
    ],
    [
      'Kotlin, in a variable',
      'Ask.kt',
      'import com.openai.client.OpenAIClient\nval ask = { q: String ->\n  c.responses().create(ResponseCreateParams.builder().model("m").input(q).build())\n}\n',
    ],
  ])('may be somewhere else: %s', (_, file, text) => {
    const { 'LR7-context-budget': found } = flow({ file, text });
    expect(found?.state).toBe('unknown');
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
    ...['if err != nil {\nreturn a, err\n', 'err = f(res)\nreturn a, err\n'],
    'if f(res) != "" { return a, err }\n',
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
