import { menuLine, menuLineProblems } from '../menu-line';

describe('menuLine', () => {
  it('is the category, a middle dot and the summary', () => {
    expect(
      menuLine({ category: 'Planning', summary: 'A short plan for small jobs' })
    ).toBe('Planning · A short plan for small jobs');
  });

  it('is the summary alone for a skill with no category', () => {
    expect(menuLine({ category: null, summary: 'Sets up the toolbox' })).toBe(
      'Sets up the toolbox'
    );
  });
});

describe('menuLineProblems', () => {
  it('requires a summary on a public skill', () => {
    expect(
      menuLineProblems({ surface: 'public', ideEligible: true, summary: null })
    ).toEqual(['summary is required']);
  });

  it('requires a summary on an internal skill a launcher puts in the menu', () => {
    expect(
      menuLineProblems({
        surface: 'internal',
        ideEligible: true,
        summary: null,
      })
    ).toEqual(['summary is required']);
  });

  it('asks nothing of an internal skill no launcher names', () => {
    expect(
      menuLineProblems({
        surface: 'internal',
        ideEligible: false,
        summary: null,
      })
    ).toEqual([]);
  });

  it('accepts a menu skill with a summary', () => {
    expect(
      menuLineProblems({
        surface: 'public',
        ideEligible: true,
        summary: 'A short plan for small jobs',
      })
    ).toEqual([]);
  });

  it('refuses a menu line over 80 characters', () => {
    expect(
      menuLineProblems({
        surface: 'public',
        ideEligible: true,
        category: 'Building with a team of agents',
        summary: 'You manage a team of agents that builds a feature end to end',
      })
    ).toEqual([
      'menu line "Building with a team of agents · You manage a team of agents that builds a feature end to end" is over 80 characters',
    ]);
  });
});
