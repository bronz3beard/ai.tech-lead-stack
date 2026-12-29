/** Evals in TypeScript that keep each answer beside its question: what they ask
 * of the answer counts, and what they ask of its neighbours
 * (`c.level === 'hard'`) says nothing about it. */
import { whyNotJudged } from '../answer-ends';
import { parseSource } from '../ast';
import { ONLY_THERE } from '../note';
import { valueNamesIn } from '../sure-uses';
import { stateOf } from './fixtures/state-of';
import { timeOf } from './fixtures/time-of';

/** Why nothing judges what `ask` gives. */
const whyNot = (text: string) => {
  const sf = parseSource({ path: 'a.ts', text });
  return whyNotJudged({
    starts: valueNamesIn(sf).filter((id) => id.text === 'ask'),
    sources: new Map([['a.ts', sf]]),
  });
};
const KEEPS =
  'const rows = await Promise.all(cases.map(async (c) => ({ ...c, got: await ask(c.q) })));\n';
const LOOP =
  "const rows = [{ id: 1, q: 'a', want: 'b', level: 'hard' }];\nfor (const c of rows) c.got = await ask(c.q);\n";
const JUDGES =
  'if (rows.some((r) => !r.got.includes(r.want))) process.exit(1);';
const LOOKS =
  "if (rows.some((r) => r.level === 'hard' && !r.got)) process.exit(1);";

describe('an answer that is kept beside its question', () => {
  it.each([
    ['for (const c of cases) c.got = await ask(c.q);\n'],
    [
      'for (const c of cases) {\n  const got = await ask(c.q);\n  c.got = got;\n}\n',
    ],
    ['for (const c of cases) Object.assign(c, { got: await ask(c.q) });\n'],
    [
      'for (const c of cases) {\n  const got = await ask(c.q);\n  Object.assign(c, { got });\n}\n',
    ],
    [
      'for (let i = 0; i < cases.length; i++) cases[i].got = await ask(cases[i].q);\n',
    ],
    ['for (const [i, c] of cases.entries()) c.got = await ask(c.q);\n'],
    [
      'await Promise.all(cases.map(async (c) => {\n  c.got = await ask(c.q);\n}));\n',
    ],
    [
      'const run = async (c) => {\n  c.got = await ask(c.q);\n};\nfor (const one of cases) await run(one);\n',
    ],
    [
      'async function run(all) {\n  for (const c of all) c.got = await ask(c.q);\n}\nawait run(cases);\n',
    ],
    [
      "import pMap from 'p-map';\nawait pMap(cases, async (c) => {\n  c.got = await ask(c.q);\n});\n",
    ],
    [
      'const got = await Promise.all(cases.map((c) => ask(c.q)));\ncases.forEach((c, i) => {\n  c.got = got[i];\n});\n',
    ],
    [
      'const rows = await Promise.all(cases.map(async (c) => ({ ...c, got: await ask(c.q) })));\n',
    ],
    [
      'const run = async (c) => ({ ...c, got: await ask(c.q) });\nconst rows = await Promise.all(cases.map(run));\n',
    ],
    [
      'const rows = [];\nfor (const c of cases) rows.push({ id: c.id, want: c.want, level: c.level, got: await ask(c.q) });\n',
    ],
  ])('by the loop: %s', (keeps) => {
    const rows = keeps.includes('const rows') ? 'rows' : 'cases';
    expect(whyNot(keeps + JUDGES.replace('rows', rows))).toBe('');
    expect(whyNot(keeps + LOOKS.replace('rows', rows))).toBe(ONLY_THERE);
  });

  it.each([
    [
      'const failed = rows.filter((r) => !r.got.includes(r.want)).map((r) => r.q);\nif (failed.length > 0) {\n  console.log(failed);\n  process.exit(1);\n}',
    ],
    [
      "const hard = rows.filter((r) => r.level === 'hard');\nprocess.exit(hard.filter((r) => r.got !== r.want).length);",
    ],
    [
      'const wrong = rows.filter((r) => r.got !== r.want);\nassert.deepEqual(wrong, []);',
    ],
    ['for (const { got, want } of rows) assert(got.includes(want));'],
    [
      'const right = ({ got, want }) => got.includes(want);\nassert(rows.every(right));',
    ],
    [
      'const right = (want, got) => got.includes(want);\nassert(rows.every((r) => right(r.want, r.got)));',
    ],
    [
      "const by = Object.fromEntries(rows.map((r) => [r.id, r]));\nassert(by.a.got === 'Paris');",
    ],
    ['assert.deepEqual(rows.map((r) => r.got), rows.map((r) => r.want));'],
    ["assert.deepEqual(rows, JSON.parse(readFileSync('want.json', 'utf8')));"],
    ["assert(!JSON.stringify(rows).includes('sorry'));"],
    [
      "for (const r of rows) for (const value of Object.values(r)) assert(value !== 'sorry');",
    ],
    ["const key = 'got';\nassert(rows[0][key] === 'Paris');"],
    ["import { score } from 'judge-kit';\nassert(score(rows) > 0.8);"],
    [
      'for (const r of rows) r.ok = r.got.includes(r.want);\nassert(rows.every((r) => r.ok));',
    ],
    [
      "const answered = rows.filter((r) => r.got).map((r) => r.q);\nassert.deepEqual(answered, ['a']);",
    ],
    [
      "const silent = rows.filter((r) => !r.got).map((r) => r.q);\nexpect(silent).toEqual(['b']);",
    ],
  ])('is judged: %s', (text) => {
    expect(whyNot(KEEPS + text)).toBe('');
    expect(whyNot(LOOP + text)).toBe('');
  });

  it.each([
    [
      'const failed = rows.filter((r) => !r.got).map((r) => r.q);\nif (failed.length > 0) {\n  console.log(failed);\n  process.exit(1);\n}',
    ],
    [
      'const failed = rows.filter((r) => !r.got);\nassert.deepEqual(failed, []);',
    ],
    [
      'const failed = rows.filter((r) => !r.got).map((r) => r.id);\nexpect(failed).toEqual([]);',
    ],
    [
      "const hard = rows.filter((r) => r.level === 'hard');\nprocess.exit(hard.filter((r) => !r.got).length);",
    ],
    [
      "for (const r of rows) {\n  if (r.level === 'easy') continue;\n  assert(r.got, r.q);\n}",
    ],
    [
      "for (const { q, got, level } of rows) {\n  if (level === 'easy') continue;\n  assert(got, q);\n}",
    ],
    ['rows.sort((a, b) => a.id - b.id);\nassert(rows.every((r) => r.got));'],
    ['for (const r of rows) if (!r.got) throw new Error(r.q);'],
    [
      'const by = Object.fromEntries(rows.map((r) => [r.q, r.got]));\nassert(Object.values(by).every(Boolean));',
    ],
    [
      'const by = Object.fromEntries(rows.map((r) => [r.id, r]));\nassert(by.a.got);',
    ],
    [
      "for (const r of rows) r.ok = !!r.got;\nconst rate = rows.filter((r) => r.ok && r.level === 'hard').length / rows.length;\nassert(rate > 0.8);",
    ],
  ])('only has to be there: %s', (text) => {
    expect(whyNot(KEEPS + text)).toBe(ONLY_THERE);
    expect(whyNot(LOOP + text)).toBe(ONLY_THERE);
  });

  it.each([
    [
      'const by = {};\nfor (const c of cases) by[c.id] = { level: c.level, got: await ask(c.q) };\n',
      'for (const [id, r] of Object.entries(by)) assert(r.got.includes(WANT[id]));',
      "for (const r of Object.values(by)) if (r.level === 'hard') assert(r.got);",
    ],
    [
      'const by = {};\nfor (const c of cases) (by[c.level] ??= []).push({ want: c.want, got: await ask(c.q) });\n',
      'assert(by.hard.every((r) => r.got.includes(r.want)));',
      "assert(by.hard.every((r) => r.want === 'x' || r.got));",
    ],
    [
      'const by = new Map();\nfor (const c of cases) by.set(c.id, { level: c.level, got: await ask(c.q) });\n',
      'for (const [id, r] of by) assert(r.got.includes(WANT[id]));',
      "for (const [, r] of by) if (r.level === 'hard') assert(r.got);",
    ],
    [
      'const out = { answers: [], n: 0 };\nfor (const c of cases) {\n  out.answers.push(await ask(c.q));\n  out.n += 1;\n}\n',
      "assert(out.answers[0].includes('Paris'));",
      'assert(out.n === 3 && out.answers.every(Boolean));',
    ],
    [
      'for (const c of cases) c.result = { text: await ask(c.q), ms: 1 };\n',
      'assert(cases.every((c) => c.result.text.includes(c.want)));',
      'assert(cases.every((c) => c.result.text && c.result.ms < 200));',
    ],
    [
      "const chat = { messages: [{ role: 'user', content: 'q' }] };\nchat.messages.push({ role: 'assistant', content: await ask('q') });\n",
      "assert(chat.messages.at(-1).content.includes('Paris'));",
      "assert(chat.messages.at(-1).role === 'assistant' && chat.messages.at(-1).content);",
    ],
    [
      'beforeAll(async () => {\n  for (const c of cases) c.got = await ask(c.q);\n});\n',
      "it.each(cases)('$q', ({ got, want }) => {\n  expect(got).toContain(want);\n});",
      "it.each(cases)('$q', ({ got, level }) => {\n  if (level === 'easy') return;\n  expect(got).toBeTruthy();\n});",
    ],
  ])('in something else: %s', (keeps, right, there) => {
    expect(whyNot(keeps + right)).toBe('');
    expect(whyNot(keeps + there)).toBe(ONLY_THERE);
  });
});

it.each([
  ["const by = { [k]: await ask('q') };\nassert(by.a.includes('x'));"],
  [
    'let by = {};\nfor (const c of cases) by = { ...by, [c.id]: await ask(c.q) };\nassert.match(by.a, /x/);',
  ],
  [
    'const by = Object.assign({}, ...(await Promise.all(cases.map(async (c) => ({ [c.id]: await ask(c.q) })))));\nassert(by.a === want);',
  ],
])('is judged under the name of its key: %s', (text) => {
  expect(whyNot(text)).toBe('');
});
it('is only looked for under any key', () => {
  expect(
    whyNot(
      'let by = {};\nfor (const c of cases) by = { ...by, [c.id]: await ask(c.q) };\nfor (const c of cases) assert(by[c.id]);'
    )
  ).toBe(ONLY_THERE);
});

it.each([
  ['const { got: { items } } = r;\nassert(items.length === 3);', ''],
  ["const { got: { items: [first] } } = r;\nassert(first.name === 'x');", ''],
  ['const check = ({ got: { title } }) => !!title;\nassert(check(r));', ''],
  ['const { got: { text } } = r;\nassert(text);', ONLY_THERE],
  ['const { got, meta: { ms } } = r;\nassert(got && ms < 200);', ONLY_THERE],
])('is taken apart: %s', (text, why) => {
  expect(whyNot(`const r = { got: await ask('q'), meta };\n${text}`)).toBe(why);
});

describe('an answer that a package keeps for its scorers', () => {
  const scored = (scorer: string) =>
    whyNot(
      `const right = ${scorer};\nawait evaluate(async (c) => ({ answer: await ask(c.q) }), { data: 'cases', evaluators: [right] });`
    );
  it.each([
    [
      '({ run, example }) => ({ score: run.outputs.answer === example.outputs.answer })',
      '({ run, example }) => ({ score: run.outputs.answer ? 1 : 0 })',
    ],
    [
      '({ run: { outputs }, example }) => outputs.answer.includes(example.outputs.answer)',
      "({ run: { outputs }, example }) => example.outputs.level === 'hard' && !!outputs.answer",
    ],
    [
      '(run, example) => ({ score: run.outputs?.answer === example.outputs?.answer })',
      "(run, example) => ({ score: example.outputs.level === 'hard' && !!run.outputs?.answer })",
    ],
    [
      '({ run }) => judge(run)',
      '({ run }) => Number(run.outputs.answer.length > 0)',
    ],
    [
      'weave.op(({ modelOutput, datasetRow }) => modelOutput.answer === datasetRow.want)',
      'weave.op(({ modelOutput }) => ({ there: !!modelOutput.answer }))',
    ],
  ])('%s', (right, there) => {
    expect(scored(right)).toBe('');
    expect(scored(there)).toBe(ONLY_THERE);
  });
  it('may be judged where its name is not known', () => {
    expect(scored('({ sample, item }) => sample.answer === item.want')).toBe(
      ''
    );
  });
});

it('gives the reason when no answer may be missing', async () => {
  const files = {
    'package.json':
      '{"type":"module","scripts":{"eval":"tsx evals/run.ts"},"dependencies":{"openai":"5"}}',
    'src/ask.ts':
      "import OpenAI from 'openai';\nconst client = new OpenAI();\nexport const ask = (q) => client.responses.create({ model: 'gpt-5.5', input: q });\n",
    'evals/run.ts':
      "import assert from 'node:assert';\nimport { ask } from '../src/ask';\nconst answers = await Promise.all(['a', 'b'].map(ask));\nassert.deepEqual(answers.filter((a) => !a), []);\n",
  };
  expect(await stateOf(files, 'src/ask.ts', 'CL-EVAL')).toBe(
    `unknown evals/run.ts: ${ONLY_THERE}`
  );
});

const MANY = 2000;
const each = (text: (i: number) => string) =>
  Array.from({ length: MANY }, (_, i) => text(i)).join('');
it.each([
  ['loops', each((i) => `for (const c of cases) c.a${i} = await ask(c.q);\n`)],
  [
    'functions that give it on',
    `${each((i) => `const f${i} = (c) => f${i + 1}(c);\n`)}const f${MANY} = async (c) => { c.got = await ask(c.q); };\nfor (const c of cases) f0(c);\n`,
  ],
  [
    'members',
    each(
      (i) =>
        `const r${i} = { got: await ask('x'), n: 1 };\nassert(r${i}.n === 1);\n`
    ),
  ],
  [
    'tables',
    `const by = {};\n${each((i) => `by[k${i}] = { got: await ask('x') };\nassert(by.a${i}.n);\n`)}`,
  ],
])('stays fast on many %s', (_, text) => {
  expect(timeOf(() => whyNot(text))).toBeLessThan(8000);
});
