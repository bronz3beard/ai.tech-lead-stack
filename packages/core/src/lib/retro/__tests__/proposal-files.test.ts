import { CategoryPassSchema, ProposalsFileSchema } from '../proposal-schema';
import { MODEL_ITEM, RULE_ITEM } from './items.fixture';

const items = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ ...RULE_ITEM, id: `RP-0${i + 1}` }));
const pass = { schemaVersion: 1, runId: 'r1', category: 'gate-friction' };
const file = { schemaVersion: 1, runId: 'r1', runKind: 'plan', mode: 'full' };
const issues = (r: { error?: { issues: { message: string }[] } }) =>
  r.error?.issues.map((i) => i.message).join('; ') ?? '';

describe('CategoryPass and ProposalsFile', () => {
  it('accept a pass of 3 items and a file of 5', () => {
    expect(
      issues(
        CategoryPassSchema.safeParse({
          ...pass,
          items: [RULE_ITEM, MODEL_ITEM, RULE_ITEM],
        })
      )
    ).toBe('');
    expect(
      issues(ProposalsFileSchema.safeParse({ ...file, items: items(5) }))
    ).toBe('');
  });

  it('cap a pass at 3 items and a file at 5', () => {
    expect(
      issues(CategoryPassSchema.safeParse({ ...pass, items: items(4) }))
    ).toMatch(/./);
    expect(
      issues(ProposalsFileSchema.safeParse({ ...file, items: items(6) }))
    ).toMatch(/./);
  });

  it('a pass holds only items of its own category', () => {
    const other = { ...RULE_ITEM, category: 'handoff' };
    expect(
      issues(CategoryPassSchema.safeParse({ ...pass, items: [other] }))
    ).toMatch(/item category must be gate-friction/);
  });

  it('a file names a known run kind and mode', () => {
    expect(
      issues(
        ProposalsFileSchema.safeParse({ ...file, runKind: 'chat', items: [] })
      )
    ).toMatch(/./);
    expect(
      issues(
        ProposalsFileSchema.safeParse({ ...file, mode: 'auto', items: [] })
      )
    ).toMatch(/./);
  });
});
