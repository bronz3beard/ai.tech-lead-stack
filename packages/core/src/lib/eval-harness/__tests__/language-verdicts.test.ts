import { languageVerdicts } from '../language-verdicts';
import { DETECTOR_LIMITS } from '../report';
import { CASES } from './fixtures/language-cases';
import { ciText, verdictsOf, WF } from './fixtures/verdicts-of';

describe.each(Object.entries(CASES))('%s', (_, c) => {
  const [test, text] = c.test;
  const repo = { ...c.project, [c.file]: c.code };
  const withTest = { ...repo, [test]: text };
  const judge = (files: Record<string, string>, ...runs: string[]) =>
    verdictsOf({ files, file: c.file, ci: ciText(runs) });

  it('confirms a test that pull requests run, and names both files', () => {
    expect(judge(withTest, c.run)).toMatchObject({
      'CL-TEST': `present ${test}`,
      'CL-GATE': `present ${WF} ${test}`,
    });
  });
  it('finds a test that no pull request runs', () => {
    expect(judge(withTest, 'echo hi')).toMatchObject({
      'CL-TEST': `present ${test}`,
      'CL-GATE': `absent ${test}`,
    });
  });
  it('finds no test at all', () => {
    const got = judge(repo, c.run);
    expect(got['CL-GATE']).toBe('absent');
    expect(got).not.toHaveProperty('CL-TEST');
  });
  it('gives no tick for a test of something else', () => {
    const got = judge({ ...repo, [test]: c.otherTest }, c.run);
    expect(got['CL-GATE']).not.toMatch(/^present/);
    expect(got).not.toHaveProperty('CL-TEST');
  });
  it('cannot tell when only some tests run, or the step may not fail', () => {
    for (const run of ['make all', `${c.run} || true`, `cd x && ${c.run}`])
      expect(judge(withTest, run)['CL-GATE']).toBe(`unknown ${WF} ${test}`);
  });
  it('cannot tell when a test may be in a file that was not read', () => {
    const unread = [test.replace(/(?=\.\w+$)/, '2')];
    const got = verdictsOf({
      files: repo,
      file: c.file,
      ci: ciText([c.run]),
      unread,
    });
    expect(got['CL-GATE']).toBe(`unknown ${WF} ${unread[0]}`);
  });
});

describe.each(Object.entries(CASES))('an eval: %s', (_, c) => {
  const [file, text] = c.eval;
  const judge = (files: Record<string, string>) =>
    verdictsOf({
      files: { ...c.project, [c.file]: c.code, ...files },
      file: c.file,
    })['CL-EVAL'];
  /** The same eval, of something else. */
  const other = text.replace(/ask/gi, (m) => (m === 'Ask' ? 'Total' : 'total'));

  it('is confirmed when it runs the call', () => {
    expect(judge({ [file]: text })).toBe(`present ${file}`);
  });
  it('is missing when there is none, or only one of something else', () => {
    expect(judge({})).toBe('absent');
    expect(judge({ [file]: other })).toBe(`absent ${file}`);
  });
  it('may be in a file of cases, or in another language', () => {
    for (const f of ['evals/ask.json', 'tools/eval_flags.py'])
      expect(judge({ [f]: '[]' })).toBe(`unknown ${f}`);
  });
  it('is not in those once there is a program that runs evals', () => {
    const files = {
      [file]: other,
      'evals/total.json': '[]',
      'tools/eval_flags.py': 'print("flags")\n',
    };
    expect(judge(files)).toBe(`absent ${file}`);
    // Unless they name the call, or the tool that runs them.
    for (const f of ['evals/ask.json', 'promptfooconfig.yaml'])
      expect(judge({ ...files, [f]: '[]' })).toBe(`unknown ${f}`);
    const py = { 'tools/eval_flags.py': 'run("http://localhost:1/")\n' };
    expect(judge({ ...files, ...py })).toBe('unknown tools/eval_flags.py');
  });
});

it('is no eval when an evaluation page of the product uses it', () => {
  const c = CASES.Ruby;
  const files = {
    [c.file]: c.code,
    'lib/eval.rb':
      'require_relative "ask"\nclass Checker\n  def go = Asker.new.ask(c, "q")\nend\nChecker.new.go\n',
    'app/evaluation_page.rb':
      'require_relative "../lib/eval"\nChecker.new.go\n',
  };
  expect(verdictsOf({ files, file: c.file })['CL-EVAL']).toBe(
    'unknown app/evaluation_page.rb lib/eval.rb'
  );
});
it('may be a script that reads its arguments', () => {
  const c = CASES.PHP;
  const text = `${c.eval[1]}$name = $_SERVER["argv"][1];\n`;
  const files = { ...c.project, [c.file]: c.code, [c.eval[0]]: text };
  expect(verdictsOf({ files, file: c.file })['CL-EVAL']).toBe(
    `present ${c.eval[0]}`
  );
});

it('says only what it knows of a prompt or a language it has no rules for', () => {
  const place = { id: 'x', line: 1 } as const;
  const verdicts = languageVerdicts({
    touchpoints: [
      { ...place, file: 'a.go', class: 'prompt' },
      { ...place, file: 'a.lua', class: 'text-generation' },
    ],
    texts: ['a.go', 'a.lua'].map((file) => ({ file, text: 'x' })),
    evals: [],
    workflows: [],
    otherCi: [],
  });
  expect(verdicts).toEqual([
    { touchpointId: 'x', rung: 'CL-EVAL', state: 'absent', evidence: [] },
  ]);
});

/** Each case is a row of the report's detector-limits table. */
describe('known limits', () => {
  const go = CASES.Go;
  const [test, text] = go.test;
  /** The file of the call, with a function that calls no model. */
  const code = `${go.code}func Total(n int) int { return n }\n`;
  it.each<[string, string, Record<string, string>, string, string[]?]>([
    [
      'a test through a helper that looks like the product',
      'CL-GATE',
      {
        'e2e/e_test.go':
          'package e2e\nfunc TestA(t *testing.T) { start.Up() }\n',
        'internal/start/up.go':
          'package start\nfunc Up() { exec.Command("./bin/server").Run() }\n',
      },
      'absent',
    ],
    [
      'an eval under another name',
      'CL-EVAL',
      { 'quality/main.go': go.eval[1] },
      'absent',
    ],
    [
      'other code in the file of the call: its test',
      'CL-GATE',
      { [go.file]: code, [test]: go.otherTest },
      `present ${WF} ${test}`,
    ],
    [
      'other code in the file of the call: its eval',
      'CL-EVAL',
      {
        [go.file]: code,
        'evals/main.go':
          'package main\nimport "example.com/x/ask"\nfunc main() { ask.Total(1) }\n',
      },
      'present evals/main.go',
    ],
    [
      'a worker of the product named eval',
      'CL-EVAL',
      {
        'cmd/eval-worker/main.go':
          'package main\nimport "example.com/x/ask"\nfunc main() { for range jobs { ask.Ask(c, "q") } }\n',
      },
      'present cmd/eval-worker/main.go',
    ],
    [
      'a target of make',
      'CL-GATE',
      { [test]: text },
      `unknown ${WF} ${test}`,
      ['make test'],
    ],
  ])('%s', (_, rung, files, want, runs = [go.run]) => {
    const all = { ...go.project, [go.file]: go.code, ...files };
    const got = verdictsOf({ files: all, file: go.file, ci: ciText(runs) });
    expect(got[rung]).toBe(want);
  });
  it('a Maven parent from a registry', () => {
    const c = CASES.Kotlin;
    const files = {
      [c.file]: c.code,
      [c.test[0]]: c.test[1],
      'pom.xml': '<parent><artifactId>company-parent</artifactId></parent>',
    };
    expect(
      verdictsOf({ files, file: c.file, ci: ciText([c.run]) })['CL-GATE']
    ).toMatch(/^present/);
  });
  it('a base branch with another name', () => {
    const got = verdictsOf({
      files: { ...go.project, [go.file]: go.code, [test]: text },
      file: go.file,
      ci: ciText([go.run], '{ pull_request: { branches: [stable] } }'),
    });
    expect(got['CL-GATE']).toBe(`unknown ${WF} ${test}`);
  });
  it('are in the table of the report', () => {
    expect(DETECTOR_LIMITS.map(([detector]) => detector)).toEqual(
      expect.arrayContaining([
        'Checks in other languages',
        'Evals in other languages',
      ])
    );
  });
});

it('stays fast on hostile 1 MB files', () => {
  const parts: Record<string, string[]> = {
    Go: ['//go:build ', 'skip ', '"http://x" ', '{', '\n'],
    Java: ['@a.', '@Test ', 'get(', ' ', `@${'Spring'.repeat(160_000)}`],
    'C#': ['"kind" ', '[Fact', 'Process '],
    Ruby: ['puts ', 'a.b ', ' ', '\n'],
    Rust: ['#[', '#[test', '#[test]\n', '#[test]fn a(){', '#[cfg(', 'fn '],
  };
  const slow: string[] = [];
  for (const [name, list] of Object.entries(parts))
    for (const part of list) {
      const c = CASES[name];
      const long = part.repeat(Math.max(1, 1_000_000 / part.length));
      // Not the time on the clock: other programs may keep the machine busy.
      const started = process.cpuUsage();
      verdictsOf({
        files: {
          ...c.project,
          [c.file]: c.code,
          // Rust splits only the files that are not in a test folder.
          ...(name === 'Rust'
            ? { [c.test[0]]: c.test[1], 'src/web.rs': long }
            : { [c.test[0]]: `${c.test[1]}\n${long}` }),
          ...(name === 'Ruby' && { 'evals/a.rb': long }),
        },
        file: c.file,
        ci: ciText([c.run]),
      });
      const { user, system } = process.cpuUsage(started);
      const ms = Math.round((user + system) / 1000);
      if (ms > 2_000) slow.push(`${name} ${JSON.stringify(part)} ${ms}`);
    }
  expect(slow).toEqual([]);
}, 120_000);
