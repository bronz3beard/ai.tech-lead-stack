/**
 * @file items.mjs
 * @description The hand-over format of delivery-forecast: one row per
 * finished item, as CSV or JSON, with the columns `id, title, type, started,
 * done, assignees`. Only `done` is required; other columns are ignored.
 * Column names match without regard to letter case. A column that is not
 * read but looks like a known one is named in a note.
 * Dates are `YYYY-MM-DD` or an ISO date and time with its zone. Several
 * assignees are separated by `;`.
 * Pure functions; nothing is read or written here.
 */

export const COLUMNS = ['id', 'title', 'type', 'started', 'done', 'assignees'];
// Our choice: a column that is not read looks like a known one when its name,
// in lower case, holds one of these.
const LOOKS_LIKE = {
  assign: 'assignees',
  start: 'started',
  done: 'done',
  title: 'title',
  // ClickUp exports the title as "Task Name".
  name: 'title',
  type: 'type',
};
const lower = (name) => name.trim().toLowerCase();

/** The record with its column names in lower case; two that collide fail. */
function lowerNames(record, fail) {
  const out = {};
  const seen = new Map();
  for (const [name, value] of Object.entries(record)) {
    const key = lower(name);
    if (seen.has(key))
      throw fail(
        `the columns "${seen.get(key)}" and "${name}" differ only in letter case`
      );
    seen.set(key, name);
    out[key] = value;
  }
  return out;
}

/** One note per column that is not read and looks like a known one. */
function lookAlikeNotes(names, doneColumn) {
  const read = new Set([...COLUMNS.filter((c) => c !== 'done'), doneColumn]);
  return names
    .filter((name) => !read.has(lower(name)))
    .flatMap((name) => {
      const stem = Object.keys(LOOKS_LIKE).find((s) => lower(name).includes(s));
      return stem
        ? [
            `The column "${name.trim()}" is not read: it looks like "${LOOKS_LIKE[stem]}". Rename it if it holds that.`,
          ]
        : [];
    });
}

/**
 * Rows of fields from CSV text (RFC 4180: quotes, doubled quotes, CRLF). A
 * quote opens a field only as its first character, and only a comma or a line
 * end may follow the closing quote; anything else is an error that names the
 * line of the file, so a stray quote never merges two rows.
 */
function parseCsv(text) {
  const rows = [];
  let [row, field, quoted, closed, line, opened] = [[], '', false, false, 1, 0];
  const fail = (at, message) => new Error(`line ${at}: ${message}`);
  const endField = () => (row.push(field), (field = ''), (closed = false));
  const endRow = () => (endField(), rows.push(row), (row = []));
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') field += text[++i];
      else [quoted, closed] = [false, true];
    } else if (char === ',') endField();
    else if (char === '\n') endRow();
    else if (char === '\r') continue;
    else if (closed) throw fail(line, 'text after a closing quote');
    else if (char !== '"') field += char;
    else if (field)
      throw fail(
        line,
        'a quote inside a field that does not start with a quote'
      );
    else [quoted, opened] = [true, line];
    if (char === '\n') line += 1;
  }
  if (quoted) throw fail(opened, 'a quoted field is never closed');
  if (field || row.length || closed) endRow();
  return rows.filter((fields) => fields.some(Boolean));
}

function csvRecords(text) {
  const [header = [], ...rows] = parseCsv(text);
  return rows.map((fields) =>
    Object.fromEntries(header.map((name, i) => [name.trim(), fields[i] ?? '']))
  );
}

function jsonRecords(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('the hand-over file is not valid JSON');
  }
  if (!Array.isArray(value))
    throw new Error('the hand-over JSON must be a list of items');
  return value;
}

/** Milliseconds of a day (00:00 UTC) or of a date and time with its zone. */
function dateMs(text) {
  const [, day, time] =
    /^(\d{4}-\d{2}-\d{2})(T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?$/.exec(text) ?? [];
  const midnight = Date.parse(`${day}T00:00:00Z`);
  // 2026-02-30 would parse as 2 March: the day must exist.
  if (Number.isNaN(midnight)) return NaN;
  if (new Date(midnight).toISOString().slice(0, 10) !== day) return NaN;
  return time ? Date.parse(text) : midnight;
}

const text = (value) => String(value ?? '').trim();

/**
 * `{ items, notes }`: the finished items of a hand-over file, `{ id, title,
 * type, started, done, assignees }` with `started` and `done` in milliseconds
 * (`started` may be null), and the look-alike notes. `format` is `csv` or
 * `json`; `doneColumn` names the column of the done date when a tracker export
 * calls it something else.
 */
export function parseHandOver({ text: content, format, doneColumn = 'done' }) {
  if (format !== 'csv' && format !== 'json')
    throw new Error('the hand-over file must end in .csv or .json');
  const records = format === 'csv' ? csvRecords(content) : jsonRecords(content);
  if (!records.length) throw new Error('the hand-over file has no items');
  const columns = Object.keys(records[0] ?? {});
  const doneKey = lower(doneColumn);
  if (format === 'csv' && !columns.map(lower).includes(doneKey))
    throw new Error(
      `no "${doneColumn}" column (found: ${columns.join(', ')}): name it with --done-column`
    );
  const names = new Set();
  const ids = new Set();
  const items = records.map((given, i) => {
    const fail = (message) => new Error(`row ${i + 1}: ${message}`);
    if (!given || typeof given !== 'object') throw fail('not an item');
    for (const name of Object.keys(given)) names.add(name);
    const record = lowerNames(given, fail);
    const date = (name, column) => {
      const ms = dateMs(text(record[column]));
      if (Number.isNaN(ms))
        throw fail(
          `${name} is not a date (YYYY-MM-DD or ISO): ${text(record[column])}`
        );
      return ms;
    };
    if (!text(record[doneKey]))
      throw fail('no done date; the hand-over holds finished items only');
    const done = date('done', doneKey);
    const started = text(record.started) ? date('started', 'started') : null;
    if (started !== null && started > done) throw fail('started is after done');
    // A JSON id may be a whole number or null; anything else that is not text
    // would be "[object Object]", and a fraction or a number too large to
    // keep exact is no id two items could not share.
    const idType = record.id === null ? 'undefined' : typeof record.id;
    if (
      !['string', 'number', 'undefined'].includes(idType) ||
      (idType === 'number' && !Number.isInteger(record.id))
    )
      throw fail('id is not text or a whole number');
    if (idType === 'number' && !Number.isSafeInteger(record.id))
      throw fail(
        'id is a number too large to keep exact; write it in quotes, as text'
      );
    const id = text(record.id);
    if (id && ids.has(id)) throw fail(`id "${id}" is used twice`);
    ids.add(id);
    const named = record.assignees ?? '';
    const list = Array.isArray(named) ? named : [named];
    if (list.some((name) => typeof name !== 'string'))
      throw fail('assignees are not text');
    const assignees = Array.isArray(named) ? named : named.split(';');
    const title = record.title ?? '';
    if (typeof title !== 'string') throw fail('title is not text');
    return {
      id,
      title,
      type: text(record.type),
      started,
      done,
      assignees: assignees.map(text).filter(Boolean),
    };
  });
  return { items, notes: lookAlikeNotes([...names], doneKey) };
}
