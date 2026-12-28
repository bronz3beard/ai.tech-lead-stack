import ts from 'typescript';

import { callsOf, parseSource } from '../ast';
import { useOfResult } from '../result-uses';

/** What a function does with the `text` of a model call. */
const use = (body: string, call = 'const { text } = await ask(q);') => {
  const text = `async function go(q) { ${call} ${body} }`;
  const sf = parseSource({ path: 'a.ts', text });
  const { node } = callsOf(sf).find((c) => c.callee === 'ask')!;
  const { body: scope } = sf.statements[0] as ts.FunctionDeclaration;
  return useOfResult({ scope: scope!, call: node });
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
  ['read', 'let bad = null; const data = JSON.parse(text); if (q) bad = S.safeParse(data).error; if (bad) throw bad; return data;'],
  ['checked', 'const { success, data } = S.safeParse(JSON.parse(text)); if (!success) return null; return data;'],
  ['checked', `${DATA} const ok = S.safeParse(data).success; if (!ok) throw new Error('x'); return data;`],
  ['checked', `${DATA} if (Array.isArray(data)) return []; return S.parse(data);`],
  ['unsure', `${DATA} if (data.length) return data.map((x) => S.parse(x)); return S.parse(data);`],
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

const many = (part: string) => part.repeat(1_000_000 / part.length);
it.each([
  ['checks', many('S.parse(JSON.parse(text));'), 'checked'],
  ['reads', `${DATA}S.parse(data);${many('data.a;')}`, 'checked'],
  ['raw returns', `S.parse(text);${many('if(q)return text;')}`, 'checked'],
  ['checks of a part', `${DATA}${many('S.parse(data.a.b.c.d);')}`, 'checked'],
  ['names', many('{const d=JSON.parse(text);S.parse(d)}d;'), 'checked'],
])('stays fast on very many %s', (_label, body, expected) => {
  const { user } = process.cpuUsage();
  expect(use(body)).toBe(expected);
  // The time of this process, so that a busy machine does not count.
  expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
});

it('does not follow a value that comes from very many calls', () => {
  const call = `const { text } = ${'await ask(q) ?? '.repeat(1_400)}null;`;
  const body = many('S.parse(JSON.parse(text));');
  const { user } = process.cpuUsage();
  expect(use(body, call)).toBe('open');
  expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
});
