// Deterministic candidates from a digest (retro plan §1.3). Thresholds live here, nowhere else.
export const MAX_ROUNDS = 2;
export const UNFINISHED = ['CAPPED', 'PARKED', 'ABORTED', 'UNREVIEWED'];

const rounds = (d) => Math.max(d.gates?.length ?? 0, d.scores?.length ?? 0);
const present = (d, keys) => keys.filter((k) => d[k] !== undefined);

const RULES = [
  { ruleId: 'loop.rounds', category: 'gate-friction', classification: 'mechanical', rung: 'CL-GATE',
    fires: (d) => rounds(d) > MAX_ROUNDS, evidence: (d) => present(d, ['gates', 'scores']),
    title: 'Review needed more than two rounds',
    change: 'Find the check (type, test, lint or hook) that would have caught the repeated findings before review, and wire it in.' },
  { ruleId: 'loop.unfinished', category: 'plan-quality', classification: 'judgement', rung: 'CL-HUMAN',
    fires: (d) => UNFINISHED.includes(d.status), evidence: () => ['status'],
    title: 'The run ended without an approved result',
    change: 'Decide whether the plan was too large for one run or a gate could not be met, and split or rescope it.' },
  { ruleId: 'loop.separation', category: 'gate-friction', classification: 'mechanical', rung: 'CL-GATE',
    fires: (d) => d.separation?.criticAdvisory === true || ['L2', 'L3'].includes(d.separation?.isolation),
    evidence: () => ['separation'],
    title: 'The review was not independent of the writer',
    change: 'Make a cross-model reviewer available (resolve-critic rung) so the same model does not grade its own work.' },
  { ruleId: 'loop.budget', category: 'plan-quality', classification: 'mechanical', rung: 'CL-GATE',
    fires: (d) => d.status === 'CAPPED' || (d.budget !== undefined && d.budget.used >= d.budget.limit),
    evidence: (d) => present(d, ['status', 'budget']).filter((k) => k !== 'status' || d.status === 'CAPPED'),
    title: 'The run hit its turn or revision cap',
    change: 'Check the cap against the slice size and record the trajectory, so the next run is sized before it starts.' },
];

/** Rule candidates are pointer-only ProposalItems (verify null: the owner defines "done"). */
export function applyRules(digest) {
  const candidates = RULES.filter((r) => r.fires(digest)).map((r, i) => ({
    id: `RP-${String(i + 1).padStart(2, '0')}`, source: 'rule', ruleId: r.ruleId, category: r.category,
    classification: r.classification, rung: r.rung, title: r.title, change: r.change,
    evidence: r.evidence(digest).map((digestKey) => ({ digestKey })), verify: null,
  }));
  return { candidates, absent: [{ field: 'tools', reason: 'needs-analytics-or-transcript' }] };
}
