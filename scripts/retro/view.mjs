// Category view of the retro digest (retro plan §1.1, LR4: one category per model pass).
// Order matters: it is the category order the proposals file is sorted by.
const VIEW = {
  'gate-friction': { fields: ['status', 'gates', 'separation', 'lanes'], signal: ['gates', 'lanes'] },
  'plan-quality': { fields: ['status', 'scores', 'plannedVsActual'], signal: ['scores', 'plannedVsActual'] },
  'automated-checks': { fields: ['gates'], signal: ['gates'] },
  'reviewer-rules': { fields: ['gates'], signal: ['gates'] },
  handoff: { fields: ['friction', 'lanes'], signal: ['friction'] },
  // No structured source until a transcript adapter exists (R8): always reported in `absent`.
  navigation: { fields: [], signal: [] },
  'tool-economy': { fields: [], signal: [] },
  'steering-diet': { fields: [], signal: [] },
};
export const CATEGORIES = Object.keys(VIEW);
export const TRANSCRIPT_ONLY = CATEGORIES.filter((c) => VIEW[c].fields.length === 0);

const filled = (v) => {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'string') return v.trim() !== '';
  return v !== undefined && v !== null && (typeof v !== 'object' || Object.keys(v).length > 0);
};
const own = (d, c) => (d.candidates ?? []).filter((x) => x.category === c);

/** Categories worth a model pass: a non-context field is filled, or a rule fired in it. */
export const categoriesWithSignal = (d) =>
  CATEGORIES.filter((c) => VIEW[c].signal.some((f) => filled(d[f])) || own(d, c).length > 0);

/** The sub-digest one fresh model pass sees: its category's fields and candidates only. */
export function categoryView(d, category) {
  if (!VIEW[category]) throw new Error(`unknown category "${category}"; use one of: ${CATEGORIES.join(', ')}`);
  const view = { schemaVersion: d.schemaVersion, mode: d.mode, runId: d.runId, runKind: d.runKind, category };
  for (const f of VIEW[category].fields) {
    if (!filled(d[f])) continue;
    view[f] = category === 'handoff' && f === 'lanes' ? d.lanes.map(({ status }) => ({ status })) : d[f];
  }
  const absent = (d.absent ?? []).filter((a) => a.field === category);
  return { ...view, ...(absent.length && { absent }), candidates: own(d, category) };
}
