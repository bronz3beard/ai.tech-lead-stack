import { ProposalItemSchema } from '../proposal-schema';
import { MODEL_ITEM, RULE_ITEM } from './items.fixture';

const issues = (value: object) => {
  const r = ProposalItemSchema.safeParse(value);
  return r.success ? '' : r.error.issues.map((i) => i.message).join('; ');
};

describe('ProposalItem', () => {
  it('accepts a rule candidate and a model item', () => {
    expect([issues(RULE_ITEM), issues(MODEL_ITEM)]).toEqual(['', '']);
  });

  it.each([
    ['mechanical + CL-JUDGE', { rung: 'CL-JUDGE' }, /mechanical needs/],
    ['model item, verify null', { ...MODEL_ITEM, verify: null }, /verify null/],
    ['no evidence', { evidence: [] }, /too_small|>=1|at least/i],
    [
      'evidence path with ..',
      { evidence: [{ path: '../x.md' }] },
      /\.\. segment/,
    ],
    ['evidence line 0', { evidence: [{ path: 'a.md', line: 0 }] }, /./],
    ['a malformed id', { id: 'RP-1' }, /./],
    ['an unknown key', { note: 'x' }, /unrecognized/i],
  ])('rejects %s', (_name, patch, message) => {
    expect(issues({ ...RULE_ITEM, ...patch })).toMatch(message);
  });
});
