import surfaces from '../../../../../.ai/agent-surfaces.json';
import { SKILL_DOMAINS, skillDomain } from './skill-domain';

describe('skillDomain', () => {
  it('gives every skill and launcher the domain its frontmatter declares', () => {
    for (const entry of surfaces.entries) {
      expect([skillDomain(entry.name), skillDomain(entry.skill)]).toEqual([
        entry.domain,
        entry.domain,
      ]);
    }
  });

  it.each([
    ['aristotle-maieutic-engine', 'shared'],
    ['PM Action Item Mapper', 'product'],
    ['hr-ad-distributor', 'hiring'],
  ])('maps %p to %p, whatever the spelling', (name, domain) => {
    expect(skillDomain(name)).toBe(domain);
  });

  it.each(['analysis:ask', 'code_search', 'unknown'])(
    'has no domain for %p, which is not a skill',
    (name) => {
      expect(skillDomain(name)).toBeNull();
    }
  );
});

describe('SKILL_DOMAINS', () => {
  it('lists each declared domain once, sorted', () => {
    expect(SKILL_DOMAINS).toEqual(['eng', 'hiring', 'product', 'shared']);
  });
});
