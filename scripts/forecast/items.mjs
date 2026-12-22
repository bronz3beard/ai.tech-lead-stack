/**
 * @file items.mjs
 * @description The hand-over format of delivery-forecast: one row per
 * finished item, as CSV or JSON, with the columns `id, title, type, started,
 * done, assignees`. Only `done` is required; other columns are ignored.
 * Dates are `YYYY-MM-DD` or an ISO date and time with its zone. Several
 * assignees are separated by `;`.
 * Pure functions; nothing is read or written here.
 */

export const COLUMNS = ['id', 'title', 'type', 'started', 'done', 'assignees'];

/** Rows of fields from CSV text (RFC 4180: quotes, doubled quotes, CRLF). */
function parseCsv(text) {
  const rows = [];
  let [row, field, quoted] = [[], '', false];
  const endField = () => (row.push(field), (field = ''));
  const endRow = () => (endField(), rows.push(row), (row = []));
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') endField();
    else if (char === '\n') endRow();
    else if (char !== '\r') field += char;
  }
  if (quoted) throw new Error('a quoted field is never closed');
  if (field || row.length) endRow();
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
 * The finished items of a hand-over file: `{ id, title, type, started, done,
 * assignees }`, with `started` and `done` in milliseconds (`started` may be
 * null). `format` is `csv` or `json`; `doneColumn` names the column of the
 * done date when a tracker export calls it something else.
 */
export function parseItems({ text: content, format, doneColumn = 'done' }) {
  if (format !== 'csv' && format !== 'json')
    throw new Error('the hand-over file must end in .csv or .json');
  const records = format === 'csv' ? csvRecords(content) : jsonRecords(content);
  if (!records.length) throw new Error('the hand-over file has no items');
  const columns = Object.keys(records[0] ?? {});
  if (format === 'csv' && !columns.includes(doneColumn))
    throw new Error(
      `no "${doneColumn}" column (found: ${columns.join(', ')}): name it with --done-column`
    );
  const ids = new Set();
  return records.map((record, i) => {
    const fail = (message) => new Error(`row ${i + 1}: ${message}`);
    if (!record || typeof record !== 'object') throw fail('not an item');
    const date = (name, column) => {
      const ms = dateMs(text(record[column]));
      if (Number.isNaN(ms))
        throw fail(
          `${name} is not a date (YYYY-MM-DD or ISO): ${text(record[column])}`
        );
      return ms;
    };
    if (!text(record[doneColumn]))
      throw fail('no done date; the hand-over holds finished items only');
    const done = date('done', doneColumn);
    const started = text(record.started) ? date('started', 'started') : null;
    if (started > done) throw fail('started is after done');
    const id = text(record.id);
    if (id && ids.has(id)) throw fail(`id "${id}" is used twice`);
    ids.add(id);
    const assignees = Array.isArray(record.assignees)
      ? record.assignees
      : text(record.assignees).split(';');
    return {
      id,
      title: String(record.title ?? ''),
      type: text(record.type),
      started,
      done,
      assignees: assignees.map(text).filter(Boolean),
    };
  });
}
