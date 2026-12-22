import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { COLUMNS, parseHandOver } from '../forecast/items.mjs';

const parseItems = (input) => parseHandOver(input).items;
const csv = (text, more) => parseItems({ text, format: 'csv', ...more });
const json = (value, more) =>
  parseItems({ text: JSON.stringify(value), format: 'json', ...more });
const day = (text) => Date.parse(`${text}T00:00:00Z`);

describe('parseHandOver: the hand-over of finished items', () => {
  it('takes a JSON id that is a number as its text, and null as none', () => {
    assert.strictEqual(json([{ id: 12, done: '2026-10-05' }])[0].id, '12');
    assert.strictEqual(json([{ id: null, done: '2026-10-05' }])[0].id, '');
  });

  it('opens a quote only at the start of a field', () => {
    const [item] = csv('title,done\n"","2026-10-05"\r\n');
    assert.deepStrictEqual([item.title, item.done], ['', day('2026-10-05')]);
    assert.strictEqual(json([{ done: '2026-10-05' }])[0].title, '');
  });

  it('names its columns', () => {
    assert.strictEqual(
      COLUMNS.join(','),
      'id,title,type,started,done,assignees'
    );
  });

  it('reads CSV with quotes, commas and line breaks in a title', () => {
    const items = csv(
      'id,title,type,started,done,assignees\r\n' +
        'A-1,"Login, with ""SSO""",feat,2026-10-01,2026-10-05,ana;ben\n' +
        'A-2,"two\nlines",,,2026-10-06T15:30:00Z,\n'
    );
    assert.deepStrictEqual(items, [
      {
        id: 'A-1',
        title: 'Login, with "SSO"',
        type: 'feat',
        started: day('2026-10-01'),
        done: day('2026-10-05'),
        assignees: ['ana', 'ben'],
      },
      {
        id: 'A-2',
        title: 'two\nlines',
        type: '',
        started: null,
        done: Date.parse('2026-10-06T15:30:00Z'),
        assignees: [],
      },
    ]);
  });

  it('needs only the done column, in any place, and ignores other columns', () => {
    const items = csv('Status,done,Points\nClosed,2026-10-05,3\n');
    assert.deepStrictEqual(items, [
      {
        id: '',
        title: '',
        type: '',
        started: null,
        done: day('2026-10-05'),
        assignees: [],
      },
    ]);
  });

  it('takes the done date from a named column', () => {
    const text = 'id,Date closed\nA-1,2026-10-05\n';
    const [item] = csv(text, { doneColumn: 'Date closed' });
    assert.strictEqual(item.done, day('2026-10-05'));
    assert.throws(
      () => csv(text),
      /no "done" column \(found: id, Date closed\): name it with --done-column/
    );
  });

  it('matches column names without regard to letter case', () => {
    const lower = csv(
      'id,title,type,started,done,assignees\nA-1,Pay,feat,2026-10-01,2026-10-05,ana;ben\n'
    );
    const mixed = csv(
      'ID,Title,TYPE, Started ,Done,Assignees\nA-1,Pay,feat,2026-10-01,2026-10-05,ana;ben\n'
    );
    assert.deepStrictEqual(mixed, lower);
    assert.deepStrictEqual(lower[0].assignees, ['ana', 'ben']);
    const named = csv('Date Done\n2026-10-05\n', { doneColumn: 'date done' });
    assert.strictEqual(named[0].done, day('2026-10-05'));
    const [item] = json([
      { ID: 'A-1', Done: '2026-10-05', Assignees: ['ana'] },
    ]);
    assert.deepStrictEqual([item.id, item.assignees], ['A-1', ['ana']]);
    assert.throws(
      () => csv('done,Done\n2026-10-05,2026-10-06\n'),
      /the columns "done" and "Done" differ only in letter case/
    );
    assert.throws(
      () => json([{ done: '2026-10-05' }, { done: '2026-10-05', DONE: '' }]),
      /row 2: the columns "done" and "DONE" differ only in letter case/
    );
  });

  it('names a column it does not read when it looks like a known one', () => {
    const notes = (text, more) =>
      parseHandOver({ text, format: 'csv', ...more }).notes;
    assert.deepStrictEqual(
      notes(
        'Assignee,Start Date,done,Points,Status,Task Name\nana,2026-10-01,2026-10-05,3,x,a\n'
      ),
      [
        'The column "Assignee" is not read: it looks like "assignees". Rename it if it holds that.',
        'The column "Start Date" is not read: it looks like "started". Rename it if it holds that.',
        'The column "Task Name" is not read: it looks like "title". Rename it if it holds that.',
      ]
    );
    assert.deepStrictEqual(
      notes(`${COLUMNS.join(',')}\n,,,,2026-10-05,\n`),
      []
    );
    // The named done column is read, so it is not reported.
    assert.deepStrictEqual(
      notes('Date Done\n2026-10-05\n', { doneColumn: 'Date Done' }),
      []
    );
  });

  it('prints that note in the output of the tool', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-items-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'items.csv');
    fs.writeFileSync(file, 'ID,Done,Assignee\nA-1,2026-10-05,ana\n');
    const tool = fileURLToPath(
      new URL('../delivery-forecast.mjs', import.meta.url)
    );
    const run = spawnSync(
      process.execPath,
      [tool, '--items', file, '--as-of', '2026-10-11'],
      { encoding: 'utf8' }
    );
    assert.strictEqual(run.status, 0, run.stderr);
    assert.match(
      run.stdout,
      /\nThe column "Assignee" is not read: it looks like "assignees"\. Rename it if it holds that\.\n/
    );
  });

  it('reads JSON, with assignees as a list or as text', () => {
    const items = json([
      { id: 7, title: 'Pay', done: '2026-10-05', assignees: ['ana', 'ben'] },
      { done: '2026-10-06', assignees: 'ana; cy' },
    ]);
    assert.deepStrictEqual(
      items.map((i) => [i.id, i.title, i.assignees.join('+')]),
      [
        ['7', 'Pay', 'ana+ben'],
        ['', '', 'ana+cy'],
      ]
    );
  });

  for (const [name, run, message] of [
    [
      'an unknown format',
      () => parseItems({ text: '', format: 'xlsx' }),
      /the hand-over file must end in \.csv or \.json/,
    ],
    ['an empty file', () => csv(''), /the hand-over file has no items/],
    [
      'a header only',
      () => csv('id,done\n'),
      /the hand-over file has no items/,
    ],
    [
      'no done date',
      () => csv('id,done\nA-1,\n'),
      /row 1: no done date; the hand-over holds finished items only/,
    ],
    [
      'a done date that is none',
      () => csv('done\n2026-10-05\n05/10/2026\n'),
      /row 2: done is not a date \(YYYY-MM-DD or ISO\): 05\/10\/2026/,
    ],
    [
      'a day that does not exist',
      () => csv('done\n2026-02-30\n'),
      /row 1: done is not a date/,
    ],
    [
      'a start after the end',
      () => csv('started,done\n2026-10-06,2026-10-05\n'),
      /row 1: started is after done/,
    ],
    [
      'an id used twice',
      () => csv('id,done\nA-1,2026-10-05\nA-1,2026-10-06\n'),
      /row 2: id "A-1" is used twice/,
    ],
    [
      'an open quote, with the line it opened on',
      () =>
        csv('title,done\nok,2026-10-05\n"open,2026-10-05\nnext,2026-10-06\n'),
      /^Error: line 3: a quoted field is never closed$/,
    ],
    [
      'a quote inside an unquoted field, which would merge two rows',
      () =>
        csv('id,title,done\n1,5" screen,2026-10-05\n2,7" screen,2026-10-06\n'),
      /^Error: line 2: a quote inside a field that does not start with a quote$/,
    ],
    [
      'text after a closing quote',
      () => csv('title,done\n"a\nb",2026-10-05\n"c" d,2026-10-06\n'),
      /^Error: line 4: text after a closing quote$/,
    ],
    [
      'a JSON title that is not text',
      () => json([{ title: { name: 'x' }, done: '2026-10-05' }]),
      /^Error: row 1: title is not text$/,
    ],
    [
      'a JSON id that is not text or a number',
      () => json([{ id: { key: 'A-1' }, done: '2026-10-05' }]),
      /^Error: row 1: id is not text or a whole number$/,
    ],
    [
      'a JSON number id with a fraction, which is no id',
      () => json([{ id: 1.5, done: '2026-10-05' }]),
      /^Error: row 1: id is not text or a whole number$/,
    ],
    [
      'a JSON number id too large to keep exact, which two ids could share',
      () => json([{ id: 12345678901234567000, done: '2026-10-05' }]),
      /^Error: row 1: id is a number too large to keep exact; write it in quotes, as text$/,
    ],
    [
      'JSON assignees that are not text',
      () => json([{ assignees: [{ name: 'ana' }], done: '2026-10-05' }]),
      /^Error: row 1: assignees are not text$/,
    ],
    [
      'JSON assignees that are neither a list nor text',
      () => json([{ assignees: 7, done: '2026-10-05' }]),
      /^Error: row 1: assignees are not text$/,
    ],
    [
      'JSON that is not a list',
      () => json({ done: '2026-10-05' }),
      /the hand-over JSON must be a list of items/,
    ],
    [
      'JSON that does not parse',
      () => parseItems({ text: '[', format: 'json' }),
      /the hand-over file is not valid JSON/,
    ],
    [
      'a JSON item that is no object',
      () => json(['2026-10-05']),
      /row 1: not an item/,
    ],
  ])
    it(`rejects ${name}`, () => assert.throws(run, message));
});
