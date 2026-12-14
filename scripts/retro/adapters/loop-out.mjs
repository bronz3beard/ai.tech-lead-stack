import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

/**
 * Reflexion-loop run folder (`.loop-out/<run>/`) → digest fields.
 * Pointer-only (retro report §5.8): ids, statuses, numbers and enums, never free text.
 */
export async function loopOut(runPath) {
  const state = JSON.parse(await readFile(path.join(runPath, 'state.json'), 'utf8'));
  const isolation = state.activeIsolationLevel ?? state.isolation;
  const absent = [];
  const scores = normaliseScores(state);
  if (!scores) absent.push({ field: 'scores', reason: 'no known score shape' });
  const gates = await readGates(runPath, absent);
  return {
    runId: matches(state.runId, /^[\w.-]{1,80}$/) ? state.runId : path.basename(runPath),
    status: matches(state.status, /^[A-Z][A-Z_]{1,30}$/) ? state.status : null,
    separation: { isolation: matches(isolation, /^L[0-3]$/) ? isolation : null, criticAdvisory: hasAdvisory(state.criticAdvisory) },
    ...(scores && { scores }), ...(gates.length > 0 && { gates }), ...budgetOf(state), absent,
  };
}

/** The score shapes found across real runs (scores[] or {r1…}, passes, revisions, planRounds, rounds, single score). */
function normaliseScores(s) {
  const list = (items, rev, score) => items.map((i) => ({ revision: i?.[rev] ?? i?.rev, score: i?.[score] }));
  const candidates = [
    Array.isArray(s.scores) && list(s.scores, 'revision', 'score'),
    s.scores && typeof s.scores === 'object' && !Array.isArray(s.scores) &&
      Object.entries(s.scores).map(([k, score]) => ({ revision: Number(k.replace(/^r/, '')), score })),
    Array.isArray(s.passes) && list(s.passes, 'revision', 'score'),
    Array.isArray(s.revisions) && list(s.revisions, 'rev', 'overall'),
    Array.isArray(s.planRounds) && list(s.planRounds, 'round', 'score'),
    Array.isArray(s.rounds) && s.rounds.map((r) => ({ revision: r?.round, score: r?.score ?? r?.holistic })),
    typeof s.score === 'number' && [{ revision: s.revision ?? 1, score: s.score }],
  ];
  for (const found of candidates.filter(Boolean)) {
    const valid = found.filter((x) => Number.isInteger(x.revision) && typeof x.score === 'number');
    if (valid.length > 0) return valid.sort((a, b) => a.revision - b.revision);
  }
  return undefined;
}

/** Turns used against the turn budget, when the run recorded both (`turnsUsed` or `turn`). */
function budgetOf(s) {
  const used = s.turnsUsed ?? s.turn;
  return Number.isFinite(used) && Number.isFinite(s.turnBudget) ? { budget: { used, limit: s.turnBudget } } : {};
}

async function readGates(runPath, absent) {
  const files = (await readdir(runPath)).filter((f) => /^review-r\d+\.json$/.test(f));
  if (files.length === 0) absent.push({ field: 'gates', reason: 'no review-rN.json' });
  const gates = [];
  for (const file of files) {
    let review;
    try {
      review = JSON.parse(await readFile(path.join(runPath, file), 'utf8'));
      if (review === null || typeof review !== 'object' || Array.isArray(review)) throw new Error('not an object');
    } catch {
      absent.push({ field: 'gates', reason: `unparseable ${file}` });
      continue;
    }
    const findings = Object.fromEntries([...SEVERITIES, 'unknown'].map((s) => [s, 0]));
    for (const f of Array.isArray(review.findings) ? review.findings : []) findings[SEVERITIES.includes(f?.severity) ? f.severity : 'unknown'] += 1;
    findings.unknown += [review.blocking, review.nonBlocking].reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
    const verdict = typeof review.verdict === 'string' ? review.verdict.toLowerCase() : null;
    gates.push({ round: Number(file.match(/\d+/)[0]), verdict: matches(verdict, /^[a-z_]{2,30}$/) ? verdict : null, findings, file });
  }
  return gates.sort((a, b) => a.round - b.round);
}

// Only enum-shaped values pass; an advisory (`true` or its "STRONG — …" text) becomes a boolean: no free text leaks.
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const hasAdvisory = (value) => value === true || (typeof value === 'string' && value.trim() !== '');
