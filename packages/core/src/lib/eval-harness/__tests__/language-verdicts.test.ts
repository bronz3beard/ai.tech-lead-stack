import { languageVerdicts } from '../language-verdicts';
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
