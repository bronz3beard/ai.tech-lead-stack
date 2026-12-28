import { callsOf, parseSource } from '../ast';
import { useOfResult } from '../result-uses';
import { SCHEMAS } from './fixtures/inputs';

/** What a function does with the `text` of a model call. */
const use = (body: string, call = 'const { text } = await ask(q);') => {
  const text = `async function go(q, save, del) { ${call} ${body} }${SCHEMAS}`;
  const sf = parseSource({ path: 'a.ts', text });
  const { node } = callsOf(sf).find((c) => c.callee === 'ask')!;
  return useOfResult({ call: node, sources: new Map() }).use;
};
const DATA = 'const data = JSON.parse(text);';

// prettier-ignore
it.each<[string, string]>([
  ['checked', 'let json; try { json = JSON.parse(text); } catch { throw new Error(`no JSON: ${text}`); } const r = S.safeParse(json); if (!r.success) throw new Error(r.error.message); return r.data;'],
  ['checked', "const t = text.replace(/x/g, '').trim(); const data = JSON.parse(t); const r = S.safeParse(data); return r.success ? r.data : null;"],
  ['checked', "const r = S.safeParse(JSON.parse(text)); if (!r.success) { logger.warn('bad', r.error); return {}; } await save(r.data); return r.data;"],
  ['checked', `try { ${DATA} return S.parse(data); } catch (e) { console.error(e, text); return null; }`],
  ['checked', 'let data = null; try { data = JSON.parse(text); } catch {} return S.parse(data);'],
  ['checked', 'let data = {}; try { data = JSON.parse(text); } catch { return null; } S.parse(data); return data;'],
  ['read', 'let data = {}; try { data = JSON.parse(text); } catch {} save(data.id); return S.parse(data);'],
  ['unsure', 'let bad = null; const data = JSON.parse(text); if (q) bad = S.safeParse(data).error; if (bad) throw bad; return data;'],
  ['checked', 'const { success, data } = S.safeParse(JSON.parse(text)); if (!success) return null; return data;'],
  ['checked', `${DATA} const ok = S.safeParse(data).success; if (!ok) throw new Error('x'); return data;`],
  ['checked', `${DATA} if (Array.isArray(data)) return []; return S.parse(data);`],
  ['checked', `${DATA} if (data.length) return data.map((x) => S.parse(x)); return S.parse(data);`],
  ['unsure', `${DATA} assertOk(S.safeParse(data)); return data;`],
  ['unsure', `${DATA} const r = S.safeParse(data); return r.success ? r.data : data;`],
  ['unsure', 'const r = S.safeParse(JSON.parse(text)); return r.success ? r.data : text;'],
  ['unsure', 'if (q) return S.parse(JSON.parse(text)); return text;'],
  ['read', `${DATA} data.rows.forEach(del); return S.parse(data);`],
  ['read', `${DATA} for (const r of data) del(r); return S.parse(data);`],
  ['read', 'const { id } = JSON.parse(text); await del(id.x); S.parse(id); return id;'],
  ['open', 'await save(text); return text;'],
])('%s: %s', (expected, body) => {
  expect(use(body)).toBe(expected);
});

const many = (part: string) => (size: number) =>
  part.repeat(size / part.length);
/** The answer for a text of 1 MB, and how much longer it takes than for a
 * quarter of it. A limit in seconds would fail on a slow or busy machine. */
const atSize = (body: (size: number) => string, call?: string) => {
  const [small, big] = [250_000, 1_000_000].map((size) => {
    const { user } = process.cpuUsage();
    const found = use(body(size), call);
    return { found, time: process.cpuUsage().user - user };
  });
  return { found: big.found, growth: big.time / small.time };
};
/** Work that grows with the square of the text takes 16 times as long. */
const MAX_GROWTH = 10;

const raw = many('if(q)return text;');
const reads = many('data.a;');
const parts = many('S.parse(data.a.b.c.d);');
it.each<[string, (size: number) => string]>([
  ['checks', many('S.parse(JSON.parse(text));')],
  ['reads', (size) => `${DATA}S.parse(data);${reads(size)}`],
  ['raw returns', (size) => `S.parse(text);${raw(size)}`],
  ['checks of a part', (size) => `${DATA}${parts(size)}`],
  ['names', many('{const d=JSON.parse(text);S.parse(d)}d;')],
])('stays fast on very many %s', (_label, body) => {
  const { found, growth } = atSize(body);
  expect(found).toBe('checked');
  expect(growth).toBeLessThan(MAX_GROWTH);
});

it('follows a value that comes from very many calls', () => {
  const call = `const { text } = ${'await ask(q) ?? '.repeat(1_400)}null;`;
  const { found, growth } = atSize(many('S.parse(JSON.parse(text));'), call);
  expect(found).toBe('checked');
  expect(growth).toBeLessThan(MAX_GROWTH);
});
