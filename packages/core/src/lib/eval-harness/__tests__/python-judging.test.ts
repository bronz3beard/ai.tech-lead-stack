import { doneBy, saysSomething } from '../python-judging';
import { around, namesIn, splitLine } from '../python-uses';

/** Reads a line with the answer `a` in it. */
function says(text: string, next: string): boolean {
  const { word, parts } = splitLine({ at: 0, text });
  const line = parts[0].text;
  return namesIn(line)
    .filter((f) => f.use.root === 'a')
    .some((f) => {
      const { before, after, calls } = around(line, f)!;
      const { chain, isCalled, at } = f.use;
      return saysSomething({
        word,
        before,
        own: line.slice(at, f.end),
        after: `${isCalled ? `.${chain.at(-1)}(` : ''}${after}`,
        isLength: calls[0]?.name === 'len',
        next: next || (parts[1]?.text ?? ''),
      });
    });
}

it.each([
  'assert a',
  'ok = a == want',
  'good += want in a',
  'hits = [w for w in words if w in a]',
  'score = 1 if a.startswith("  ") else 0',
  'match a:',
  'if len(a) > 80:',
  'if not a: raise SystemExit("  ")',
  'ok = not a',
  'score = len(a & b) / len(a | b)',
])('takes %j for a check of the answer', (text) => {
  expect(says(text, '')).toBe(true);
});

it.each<[string, string]>([
  ['print(a)', ''],
  ['print(f(a), b == c)', ''],
  ['for word in a:', ''],
  ['rows = [r for r in a]', ''],
  ['print(a[:77] + "   " if len(a) > 80 else a)', ''],
  ['if len(a) > 80:', '    a = a[:77]'],
  ['if not a: continue', ''],
  ['if len(a) % 10 == 0:', ''],
  ['if a is None:', '    print("  ")'],
  ['print(a if a is not None else "  ")', ''],
])('takes %j for none', (text, next) => {
  expect(says(text, next)).toBe(false);
});

it.each<[string, boolean, string]>([
  ['fuzz.ratio', false, 'judges'],
  ['evaluate', true, 'judges'],
  ['sys.exit', false, 'judges'],
  ['print', false, 'holds'],
  ['asyncio.run', false, 'holds'],
  ['rows.append', false, 'holds'],
  ['runner.invoke', true, 'holds'],
  ['judge.invoke', false, 'judges'],
  ['json.dump', false, 'writes'],
  ['sys.stdout.write', false, 'holds'],
])('knows what %s does with it', (name, isFunction, does) => {
  expect(doneBy(name, { isFunction })).toBe(does);
});

it.each([
  ['db.execute', 'holds'],
  ['mlflow.log_text', 'holds'],
  ['json.dump', 'writes'],
  ['assert_test', 'judges'],
  ['self.assertIn', 'judges'],
  ['metric.measure', 'judges'],
])('knows what %s does when nothing looks at what it gives', (name, does) => {
  expect(doneBy(name, { dropped: name })).toBe(does);
});
