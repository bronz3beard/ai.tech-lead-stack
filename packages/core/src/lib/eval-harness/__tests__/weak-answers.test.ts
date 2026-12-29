/** Evals that only look whether there is an answer, in TypeScript. */
import { whyNotJudged } from '../answer-ends';
import { parseSource } from '../ast';
import { ONLY_SHOWN, ONLY_THERE } from '../note';
import { valueNamesIn } from '../sure-uses';
import { timeOf } from './fixtures/time-of';

/** Why nothing judges what `ask` gives in the file `a.ts`. */
const whyNot = (text: string, others: Record<string, string> = {}) => {
  const files = Object.entries({ 'a.ts': text, ...others });
  const sources = new Map(
    files.map(([path, code]) => [path, parseSource({ path, text: code })])
  );
  const names = valueNamesIn(sources.get('a.ts')!);
  const starts = names.filter((id) => /^(?:ask|isSpam|llm)$/.test(id.text));
  return whyNotJudged({ starts, sources });
};
const A = "const a = await ask('x');\n";
const ALL = 'const all = await Promise.all(texts.map(ask));\n';

describe('an eval that only looks whether there is an answer', () => {
  it.each([
    ["assert(await ask('x'));"],
    [`${A}assert.ok(a, 'no answer');`],
    [`${A}assert.ok(a.text, \`bad: \${a.text}\`);`],
    [`${A}assert.notEqual(a, '');`],
    [`${A}assert.notStrictEqual(a.content, undefined);`],
    [`${A}assert.equal(typeof a, 'string');`],
    [`${A}assert(typeof a === 'string' && a.trim().length > 0);`],
    [`${A}assert.match(a, /\\S/);`],
    [`${A}if (!/\\S/.test(a)) process.exit(1);`],
    [`${A}if (!a.match(/.+/)) process.exit(1);`],
    [`${A}if ([null, ''].includes(a)) process.exit(1);`],
    [`${A}assert.ok(![undefined, null].includes(a));`],
    [`${A}expect([undefined, '']).not.toContain(a);`],
    [`${A}expect(a).toSatisfy((x) => !!x);`],
    [`${A}expect(a).toSatisfy((x: string) => x.trim().length > 0);`],
    [`${A}expect(a).toSatisfy(Boolean);`],
    [`${A}should(a).be.ok();`],
    [`${A}should(a).not.be.empty();`],
    [`${A}expect(a).to.be.ok;`],
    [`${A}expect(a).to.not.be.empty;`],
    [`${A}a.should.not.be.empty;`],
    [`${A}a.should.be.a('string');`],
    [`${A}z.string().min(1).parse(a);`],
    [`${A}z.string().parse(a.text);`],
    [`${A}z.string().trim().nonempty('none').parse(a);`],
    [`${A}if (!z.string().min(1).safeParse(a).success) process.exit(1);`],
    [
      `const Text = z.string().min(1);\n${A}const r = Text.safeParse(a);\nif (!r.success) throw r.error;`,
    ],
    [`${A}expect(z.string().safeParse(a).success).toBe(true);`],
    [`${A}const { success } = z.string().safeParse(a);\nassert(success);`],
    [`${A}const r = z.string().safeParse(a);\nif (r.error) throw r.error;`],
    [`${A}should(a).be.a.String();`],
    [`${A}a.length.should.be.above(0);`],
    [`${A}expect(() => z.string().min(1).parse(a)).not.toThrow();`],
    [
      "const all = await Promise.allSettled(texts.map(ask));\nif (all.some((r) => r.status === 'rejected')) process.exit(1);",
    ],
    [
      "for (const r of await Promise.allSettled(texts.map(ask)))\n  if (r.status === 'rejected') throw r.reason;",
    ],
    [
      "const [r] = await Promise.allSettled([ask('x')]);\nexpect(r.status).toBe('fulfilled');",
    ],
    [
      "const all = await Promise.allSettled(texts.map(ask));\nconst ok = all.filter(({ status }) => status === 'fulfilled');\nassert.equal(ok.length, texts.length);",
    ],
    ["import { ok } from 'node:assert';\nok((await ask('x')).choices[0]);"],
    ["expect(await ask('x')).toBeTruthy();"],
    ["await expect(ask('x')).resolves.toBeDefined();"],
    [`${A}expect(a.choices[0]?.message.content).not.toBeNull();`],
    [`${A}expect(a).not.toBe('');`],
    [`${A}expect(a.trim()).not.toEqual('');`],
    [`${A}expect(a).not.toHaveLength(0);`],
    [`${A}expect(a.length).toBeGreaterThan(0);`],
    [`${A}expect(a.length).toBeGreaterThanOrEqual(1);`],
    [`${A}expect(a.length > 0).toBe(true);`],
    [`${A}expect(!!a).toBe(true);`],
    [`${A}expect(typeof a).toBe('string');`],
    [`${A}expect(a).toEqual(expect.any(String));`],
    [`${A}expect(a).toEqual({ text: expect.any(String) });`],
    [`${A}expect(a).toBeTypeOf('string');`],
    [`${A}expect(a).to.be.a('string').and.not.be.empty;`],
    [`${A}expect(a).to.exist;`],
    [`${A}if (!a) process.exit(1);`],
    [`${A}if (!a) throw new Error(\`no answer: \${a}\`);`],
    [`${A}if (a.trim() === '') throw new Error('x');`],
    [`${A}if (0 === a.length) throw new Error('x');`],
    [`${A}if ((a?.length ?? 0) < 1) throw new Error('x');`],
    [`${A}if (a == null || a === '') { console.log('x'); process.exit(1); }`],
    [`${A}if (a) passed += 1; else failed += 1;`],
    [`${A}process.exitCode = a ? 0 : 1;`],
    [`${A}process.exit(Boolean(a) ? 0 : 1);`],
    ["const a = (await ask('x')) ?? fail('no answer');\nconsole.log(a);"],
    ["const { text } = await ask('x');\nassert.ok(text.toLowerCase());"],
    ["const { message: { content: out } } = await ask('x');\nassert.ok(out);"],
    [
      'let passed = 0;\nfor (const q of cases) passed += (await ask(q)) ? 1 : 0;\nif (passed / cases.length < 0.8) process.exit(1);',
    ],
    [
      'let passed = 0;\nfor (const q of cases) { const ok = (await ask(q)).length > 0; if (ok) passed++; }\nif (passed !== cases.length) process.exit(1);',
    ],
    [`${ALL}expect(all.every(Boolean)).toBe(true);`],
    [`${ALL}expect(all.every((a) => a.length > 0)).toBe(true);`],
    [`${ALL}if (all.some((a) => !a)) process.exit(1);`],
    [`${ALL}all.forEach((a) => expect(a).toBeTruthy());`],
    [`${ALL}for (const a of all) assert.ok(a);`],
    [`${ALL}assert.equal(all.length, texts.length);`],
    [`${ALL}if (all.filter(Boolean).length < 3) process.exit(1);`],
    [`${ALL}const good = all.filter((a) => a);\nexpect(good).toHaveLength(3);`],
    [
      `${ALL}const rate = all.reduce((n, a) => n + (a ? 1 : 0), 0) / all.length;\nassert(rate >= 0.8);`,
    ],
    [
      `${ALL}const rate = all.map((a) => (a ? 1 : 0)).filter((n) => n === 1).length / 3;\nassert(rate >= 0.8);`,
    ],
    [
      'const rows = [];\nfor (const q of cases) { const a = await ask(q); rows.push({ q, a }); }\nif (rows.some((r) => !r.a)) process.exit(1);',
    ],
    [
      'const rows = [];\nfor (const q of cases) { const a = await ask(q); rows.push({ q, pass: a.length > 0 }); }\nconst failed = rows.filter((r) => !r.pass);\nif (failed.length > 0) process.exit(1);',
    ],
    ["import * as llm from './llm';\nassert.ok(await llm.ask('x'));"],
    [
      "import _ from 'lodash';\nif (_.isEmpty(await ask('x'))) throw new Error('x');",
    ],
  ])('%s', (text) => {
    expect(whyNot(text)).toBe(ONLY_THERE);
  });

  it.each([
    [
      "const isThere = (a) => a.trim() !== '';\nassert(isThere(await ask('x')));",
    ],
    [
      'function check(a) { if (!a) throw new Error("x"); }\ncheck(await ask("x"));',
    ],
    [
      'const grade = (a) => (a ? 1 : 0);\nlet n = 0;\nn += grade(await ask("x"));\nif (n / 3 < 0.8) process.exit(1);',
    ],
    [
      'function grade(a) { return { pass: a.length > 0 }; }\nconst r = grade(await ask("x"));\nif (!r.pass) process.exit(1);',
    ],
    [
      "async function one(q) { return (await ask(q)).text; }\nassert.ok(await one('x'));",
    ],
    ["ask('x').then((a) => { if (!a) throw new Error('x'); });"],
  ])('through a function: %s', (text) => {
    expect(whyNot(text)).toBe(ONLY_THERE);
  });

  it('through a function of another file', () => {
    const text =
      "import { grade } from './b';\nif (grade(await ask('x')) < 1) process.exit(1);";
    const b = (code: string) => ({
      'b.ts': `export function grade(a) { ${code} }`,
    });
    expect(whyNot(text, b('return a ? 1 : 0;'))).toBe(ONLY_THERE);
    expect(whyNot(text, b("return a === 'y' ? 1 : 0;"))).toBe('');
  });

  const evalWith = (call: string) =>
    `import { evalite } from 'evalite';\nimport { Eval } from 'braintrust';\n${call}`;
  it.each([
    [
      "evalite('x', { data, task: (q) => ask(q), scorers: [{ name: 'there', scorer: ({ output }) => (output ? 1 : 0) }] });",
    ],
    [
      "evalite('x', { data, task: (q) => ask(q), scorers: [createScorer({ name: 'there', scorer: ({ input, output }) => ({ score: output.length > 0 ? 1 : 0, metadata: { input, output } }) })] });",
    ],
    [
      "const nonEmpty = (args) => ({ name: 'there', score: args.output ? 1 : 0 });\nEval('x', { data, task: ask, scores: [nonEmpty] });",
    ],
    [
      "describeEval('x', { data, task: async (q) => (await ask(q)).text, scorers: [async ({ output }) => ({ score: Number(!!output) })], threshold: 0.8 });",
    ],
    [
      "const { results } = await promptfoo.evaluate({ prompts, providers: [(q) => ask(q)], tests: [{ vars, assert: [{ type: 'javascript', value: (output) => output.length > 0 }] }] });\nif (results.stats.failures > 0) process.exit(1);",
    ],
    [
      "await promptfoo.evaluate({ prompts, providers: [(q) => ask(q)], tests: [{ vars, assert: [{ type: 'javascript', value: 'output.trim() !== \"\"' }] }] });",
    ],
    [
      "await evaluate((q) => ask(q), { data: 'x', evaluators: [({ outputs }) => ({ key: 'there', score: !!outputs.answer })] });",
    ],
  ])('with the scorers of a package: %s', (call) => {
    expect(whyNot(evalWith(call))).toBe(ONLY_THERE);
  });
});

describe('an eval that judges the answer', () => {
  it.each([
    [`${A}assert.ok(a);\nassert.match(a, /y/);`],
    [`${A}if (!a || !a.includes('y')) process.exit(1);`],
    [`${A}assert(a && a === want);`],
    [`${A}assert(a.length < 280);`],
    [`${A}expect(a.length).toBeGreaterThan(20);`],
    [`${A}expect(a.length).toBe(3);`],
    [`${A}if (a.split(' ').length > 50) process.exit(1);`],
    [`${A}if (!a.split('Answer:')[1]) process.exit(1);`],
    [`${A}assert.ok(a.isRefund);`],
    [`${A}const { isRefund } = a;\nif (!isRefund) process.exit(1);`],
    [`${A}const flag = a.is_refund;\nexpect(flag).toBeTruthy();`],
    [`${A}assert.equal(a.status, 'open');`],
    [`${A}expect(a).toBe(true);`],
    [`${A}expect(a).toEqual({ text: 'y' });`],
    [`${A}expect(a).toMatchSnapshot();`],
    [`${A}expect(a).to.be.a('string').that.includes('y');`],
    ["assert.ok(await isSpam('win money'));"],
    [
      "import * as llm from './llm';\nif (!(await llm.isSpam('x'))) process.exit(1);",
    ],
    // It is to say nothing.
    [`${A}expect(a).toBeNull();`],
    [`${A}expect(a).toBe('');`],
    [`${A}expect(a).toBeFalsy();`],
    [`${A}expect(!!a).toBe(false);`],
    [`${A}assert(!a);`],
    [`${A}assert.equal(a.text, null);`],
    [`${A}assert.ok(a === '');`],
    [`${A}if (a) throw new Error('it has to say nothing');`],
    // It is known for which questions there is one.
    [`${A}expect(Boolean(a)).toBe(c.hasAnswer);`],
    [
      `${A}const found = a !== null;\nif (found !== c.hasAnswer) process.exit(1);`,
    ],
    [`${ALL}expect(all.every((a) => a.includes('y'))).toBe(true);`],
    [`${ALL}assert(all.filter((a) => a.isRefund).length > 3);`],
    [`${ALL}assert.deepEqual(all.filter(Boolean), want);`],
    [
      'const rows = [];\nfor (const c of cases) { const a = await ask(c.q); rows.push({ a, ok: a === c.want }); }\nif (rows.some((r) => !r.ok)) process.exit(1);',
    ],
    [
      "import { judge } from './judge';\nassert.ok(await judge({ q: 'x', a: await ask('x') }));",
    ],
    ["evalite('x', { data, task: ask, scorers: [Levenshtein] });"],
    [
      "evalite('x', { data, task: ask, scorers: [({ output }) => (output ? 1 : 0), Factuality] });",
    ],
    [
      "evalite('x', { data, task: ask, scorers: [({ output, expected }) => (output === expected ? 1 : 0)] });",
    ],
    [
      "evalite('x', { data, task: ask, scorers: [({ output }) => (output.isRefund ? 1 : 0)] });",
    ],
    [
      "evalite('x', { data, task: ask, scorers: [({ output }) => Math.min(1, output.length / 100)] });",
    ],
    [
      "await promptfoo.evaluate({ providers: [ask], tests: [{ vars, assert: [{ type: 'contains', value: 'y' }] }] });",
    ],
    ["evalite('x', { data, task: ask });"],
    [`${A}assert(LABELS[a] && LABELS.has(a));`],
    [`${A}if (!/Par\\w+/.test(a)) process.exit(1);`],
    [`${A}if (['', 'none'].includes(a)) process.exit(1);`],
    [`${A}assert.ok([null, ''].includes(a));`],
    [`${A}expect(a).toSatisfy((x) => x.includes('y'));`],
    [`${A}expect(a).toSatisfy(isRight);`],
    [`${A}should(a).equal('y');`],
    [`${A}a.should.equal('y');`],
    [`${A}expect(a).to.be.empty;`],
    [`${A}z.string().min(20).parse(a);`],
    [`${A}z.string().max(280).parse(a);`],
    [`${A}z.string().min(1).regex(/y/).parse(a);`],
    [`${A}z.enum(['yes', 'no']).parse(a);`],
    [`${A}z.object({ title: z.string() }).parse(a);`],
    [`${A}Text.parse(a);`],
    [
      "const all = await Promise.allSettled(texts.map(ask));\nif (all.some((r) => r.status === 'rejected' || r.value !== 'y')) process.exit(1);",
    ],
    [`${A}if (a.status === 'rejected') process.exit(1);`],
    [`${A}const { status } = a;\nassert.equal(status, 'rejected');`],
    [`const status = await ask('x');\nassert.equal(status, 'rejected');`],
    [`${A}const text = z.string().parse(a);\nassert.equal(text, 'y');`],
    [`${A}if (a.match(/.+/)[0] !== 'y') process.exit(1);`],
    [`${A}if (a.match(/\\S+/g).length > 50) process.exit(1);`],
    [`${A}should.not.exist(a);`],
    [`${A}a.label.should.equal('y');`],
    [`${A}expect(() => JSON.parse(a)).not.toThrow();`],
    [`${A}if (!Array.isArray(a)) process.exit(1);`],
    [`${A}if (!a.match(/\\d+/)) process.exit(1);`],
    [`${A}const [, end] = a.split('Answer:');\nassert.ok(end);`],
    [`${ALL}assert.equal(new Set(all).size, 1);`],
  ])('%s', (text) => {
    expect(whyNot(text)).toBe('');
  });

  it.each([
    ['(q: string): Promise<boolean> { return llm(q); }'],
    ["(q) { const { text } = await llm(q);\nreturn text.trim() === 'yes'; }"],
    ['(q) { return (await llm(q)).is_refund; }'],
  ])('a function that gives a yes or no: %s', (code) => {
    const text = "import { ask } from './b';\nassert.ok(await ask('x'));";
    const b = { 'b.ts': `export async function ask${code}` };
    expect(whyNot(text, b)).toBe('');
  });
});

it.each([
  [`${A}console.log(a ? a : 'none', a || 'none', a.length > 0);`],
  [`${A}if (a) console.log(a); else console.warn('none');`],
])('an eval that only shows the answer that is there: %s', (text) => {
  expect(whyNot(text)).toBe(ONLY_SHOWN);
});
it.each([
  [`${A}console.log(a ? 'PASS' : 'FAIL');`],
  [`${A}const score = a ? 1 : 0;\nconsole.log(score);`],
  [
    "const rows = [];\nfor (const q of texts) { const a = await ask(q); rows.push({ a, pass: a !== '' }); }\nconsole.log(rows.filter((r) => r.pass).length);",
  ],
])('an eval that shows a score of whether there is one: %s', (text) => {
  expect(whyNot(text)).toBe(ONLY_THERE);
});

it('reads long chains of checks', () => {
  const names = Array.from({ length: 2000 }, (_, i) => `f${i}`);
  const chain = names.map(
    (f, i) =>
      `const ${f} = (a) => a ? ${names[i + 1] ?? 'f0'}({ ${f}: !!a, a }) : !a;`
  );
  const text = `${chain.join('\n')}\nassert(f0(await ask('x')));`;
  expect(timeOf(() => whyNot(text))).toBeLessThan(4000);
});
