import ts from 'typescript';

import { mayJudge } from '../answer-ends';
import { callsOf, parseSource } from '../ast';

/** Whether something in the file `a.ts` may judge what `ask` gives there. */
const judges = (text: string) => {
  const starts = callsOf(parseSource({ path: 'a.ts', text }))
    .map((c) => c.node.expression)
    .filter((e) => ts.isIdentifier(e) && e.text === 'ask');
  return mayJudge(starts);
};

describe('what is done with an answer', () => {
  it.each([
    ["ask('x');"],
    ["await ask('x');"],
    ["void ask('x');"],
    ["console.log(await ask('x'));"],
    ["console.log(`answer: ${await ask('x')}`);"],
    ["process.stdout.write(JSON.stringify(await ask('x')));"],
    ["const { text } = await ask('x');\nconsole.log(text.trim());"],
    ["let a;\na = await ask('x');\nconsole.table([a]);"],
    [
      "const out = [];\nfor (const q of ['x']) out.push({ q, a: await ask(q) });\nfor (const { a } of out) console.log(a);",
    ],
    [
      "const by = {};\nby.x = (await ask('x')).text ?? 'none';\nconsole.log(by);",
    ],
    [
      "const a = await ask('x');\nif (a) console.log(a); else console.warn('x');",
    ],
  ])('it is only shown: %s', (text) => {
    expect(judges(text)).toBe(false);
  });

  it.each([
    ["expect(await ask('x')).toBe('y');"],
    ["assert.match((await ask('x')).text, /y/);"],
    ["if (!(await ask('x'))) process.exit(1);"],
    ["const a = await ask('x');\nconsole.log(a.includes('y'));"],
    ["const a = await ask('x');\nconsole.log(a === 'y' ? 'right' : 'wrong');"],
    ["const a = await ask('x');\nif (a) right += 1;"],
    [
      "const a = await ask('x');\nif (a) console.log(a); else throw new Error('x');",
    ],
    [
      "const out = [];\nout.push(await ask('x'));\nawait db.insert(answers).values(out);",
    ],
    ["import { score } from 'autoevals';\nscore({ output: await ask('x') });"],
    ["this.answers.push(await ask('x'));"],
    ["export default await ask('x');"],
  ])('something may judge it: %s', (text) => {
    expect(judges(text)).toBe(true);
  });
});
