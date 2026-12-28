import { type Kind, type Nothing, readNothing } from '../python-nothing';
import { timeOf } from './fixtures/time-of';

const VALUES: Record<string, Kind[]> = {
  none: ['none'],
  empty: ['empty'],
  blank: ['blank'],
  some: ['none', 'empty'],
  request: ['in-blank'],
  short: ['text 5 1'],
  three: ['text 11 3'],
};
const { valueOf, truthOf } = readNothing(
  (name) => VALUES[name] ?? null,
  () => undefined,
  (name) => ({ MIN: 8 })[name] ?? null
);

it.each<[string, Nothing]>([
  ['""', ['empty']],
  ['"  "', ['blank']],
  ['"\\n\\t"', ['blank']],
  ['"xx"', ['text 2 1']],
  ["r'xx xx'", ['text 5 2']],
  ['f"xx"', null],
  ['" xx"', null],
  ['"" + "xx"', null],
  ['"xx" + "xx"', null],
  ['"xx" * 40', null],
  ['short.strip().lower()', ['text 5 1']],
  ['short[:2]', null],
  ['short.replace("xx", "")', null],
  ['short.data', null],
  ['three.split()', ['words 3']],
  ['three.split("x")', null],
  ['three.split()[0]', null],
  ['len(three)', ['size 11']],
  ['len(three.split())', ['size 3']],
  ['12', ['size 12']],
  ['short or "xx"', ['text 5 1']],
  ['empty or "xx"', ['text 2 1']],
  ['(None)', ['none']],
  ['[""]', null],
  ['blank.strip()', ['empty']],
  ['blank.lower()', ['blank']],
  ['blank.split(",")[0]', ['empty']],
  ['clean(blank)', null],
  ['none or ""', ['empty']],
  ['none or other', null],
  ['blank and blank.strip()', ['empty']],
  ['none if some is None else blank', ['none', 'blank']],
  ['[t.strip() for t in empty if t]', ['empty']],
  ['[t for t in blank]', null],
  ['len(empty)', ['empty']],
  ['len(blank)', null],
  ['request.get_json()', ['in-blank']],
  ['(await request.json()).get("xx", "").strip()', ['empty']],
  ['request.json.get("xx", "").strip()', ['empty']],
  ['request.text', ['blank']],
  ['empty.get("xx", "")', ['empty']],
  ['empty.get("xx", ["xx"])', null],
  ['empty.get("xx")', ['none']],
  ['request.args.get("xx", other)', null],
  ['request.args.get("xx")', ['blank', 'none']],
])('reads what %j holds', (code, value) => {
  expect(valueOf(code)).toEqual(value);
});

it.each<[string, boolean | null]>([
  ['not empty', true],
  ['not blank', false],
  ['not blank.strip()', true],
  ['not (empty and empty.strip())', true],
  ['other is None or not empty', true],
  ['not empty and not other', null],
  ['not empty and not none', true],
  ['none is None', true],
  ['none is not None', false],
  ['some is None', null],
  ['not some', true],
  ['empty == ""', true],
  ['blank == ""', false],
  ['empty != "xx"', true],
  ['some in (None, "")', true],
  ['empty not in ("xx", other)', null],
  ['len(empty) == 0', true],
  ['len(blank.strip()) < 3', true],
  ['len(blank) < 3', null],
  ['len(empty) > 0', false],
  ['len(empty) < MIN', true],
  ['len(short) < MIN', true],
  ['len(short) >= MIN', false],
  ['len(short) < MAX', null],
  ['len(short) < len(three)', true],
  ['len(short) < empty', false],
  ['len(short) == 5', true],
  ['len(short) != 5', false],
  ['len(three.split()) <= 3', true],
  ['not short', false],
  ['short is None', false],
  ['short == ""', false],
  ['short == "xxxxx"', null],
  ['short != "xx"', null],
  ['short in ("xxxxx", "")', null],
  ['short > 3', null],
  ['isinstance(empty, str)', null],
  ['(t := blank.strip())', false],
  ['request', true],
  ['other', null],
])('reads what %j gives', (code, is) => {
  expect(truthOf(code)).toBe(is);
});

it.each([
  ['brackets', '('.repeat(50_000)],
  ['words', 'empty or '.repeat(20_000)],
  ['questions', 'not '.repeat(50_000)],
  ['members', `empty${'.get(empty)'.repeat(20_000)}`],
  ['choices', '(empty if empty else '.repeat(90)],
])('stays fast on many %s', (_, code) => {
  const time = timeOf(() => {
    valueOf(code);
    truthOf(code);
  });
  expect(time).toBeLessThan(1_000);
});
