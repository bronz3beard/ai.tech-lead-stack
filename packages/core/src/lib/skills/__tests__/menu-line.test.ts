import { menuLineProblems } from '../menu-line';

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
});
