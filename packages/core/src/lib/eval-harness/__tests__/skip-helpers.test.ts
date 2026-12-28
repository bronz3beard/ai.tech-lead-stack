import ts from 'typescript';

import { parseSource } from '../ast';
import { skipsIn } from '../skip-helpers';
import { checkReader } from '../sure-uses';

it.each([
  [5, true],
  // So many are not followed to their end.
  [5000, false],
])('a skip behind %i helpers', (length, wanted) => {
  const helpers = Array.from(
    { length },
    (_, i) =>
      `function h${i}(t) { ${i + 1 < length ? `h${i + 1}(t)` : 't.skip()'}; }`
  );
  const sf = parseSource({
    path: 'a.test.ts',
    text: `${helpers.join('\n')}\nconst run = (t) => { h0(t); };`,
  });
  const last = sf.statements.at(-1) as ts.VariableStatement;
  const [{ initializer: run }] = last.declarationList.declarations;
  const [first] = ((run as ts.ArrowFunction).body as ts.Block).statements;
  expect(skipsIn(new Map([[sf.fileName, sf]]))(first)).toBe(wanted);
});

it('each statement is asked once for a skip', () => {
  const sf = parseSource({ path: 'a.test.ts', text: 'ask();'.repeat(100) });
  const maySkip = jest.fn(() => false);
  const { isRun } = checkReader(() => false, maySkip);
  expect(sf.statements.every(isRun)).toBe(true);
  expect(maySkip).toHaveBeenCalledTimes(100);
});

it('what stands before a skip still runs', () => {
  const sf = parseSource({ path: 'a.test.ts', text: 'ask(); skip(); ask();' });
  const isSkip = (s: ts.Statement) => s.getText() === 'skip();';
  const { isRun } = checkReader(() => false, isSkip);
  expect(sf.statements.map(isRun)).toEqual([true, true, false]);
});
