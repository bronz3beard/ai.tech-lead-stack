// A real rule candidate from `retro-digest --kind dev-team`, and a model item.
export const RULE_ITEM = {
  id: 'RP-01',
  source: 'rule',
  ruleId: 'devteam.rework',
  category: 'gate-friction',
  classification: 'mechanical',
  rung: 'CL-TEST',
  title: 'A slice needed more than two review rounds',
  change: 'Turn the finding that kept coming back into a test or fixture.',
  evidence: [{ digestKey: 'lanes' }],
  verify: null,
};
export const MODEL_ITEM = {
  ...RULE_ITEM,
  id: 'RP-02',
  source: 'model',
  classification: 'judgement',
  rung: 'CL-HUMAN',
  evidence: [{ path: 'docs/my notes.md', line: 3 }],
  verify: 'The next lane needs at most two review rounds.',
};
