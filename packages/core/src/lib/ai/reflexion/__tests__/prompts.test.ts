import {
  CRITIC_SYSTEM,
  GENERATOR_SYSTEM,
  RUBRIC,
  sectionRefinePrompt,
} from '../prompts';

describe('prompts.ts additions', () => {
  it('sectionRefinePrompt includes necessary constraints', () => {
    const prompt = sectionRefinePrompt('## Phase 0', 'Fix it', 'RUBRIC_TEXT');
    expect(prompt).toContain(
      'Return the complete plan. Do not alter any section except ## Phase 0'
    );
    expect(prompt).toMatchSnapshot();
  });
});

describe('test-first in the shared rubric', () => {
  const pillar3 = RUBRIC.slice(
    RUBRIC.indexOf('3. PRODUCTION-GRADE ETHOS'),
    RUBRIC.indexOf('4. MODERN WEB GUIDANCE')
  );

  it('pillar 3 requires a test that fails before the code', () => {
    expect(pillar3).toContain('Expected failure:');
    expect(pillar3).toMatch(/first task of (every|each) slice/i);
    expect(pillar3).toMatch(/fails? for the stated reason/i);
  });

  it('pillar 3 guards the acceptance test', () => {
    expect(pillar3).toMatch(/deleted, skipped or weakened/i);
  });

  it('the generator and the critic share that rubric', () => {
    expect(GENERATOR_SYSTEM).toContain(pillar3);
    expect(CRITIC_SYSTEM).toContain(pillar3);
  });

  it('the generator format names the slice tag, the label and the exemption', () => {
    const format = GENERATOR_SYSTEM.slice(
      GENERATOR_SYSTEM.indexOf('OUTPUT FORMAT')
    );
    expect(format).toContain('[S<n>]');
    expect(format).toContain('Expected failure:');
    expect(format).toContain('Behaviour change: none');
  });
});
