import { personShare, splitStarters, starterNote } from '../started-by';

describe('splitStarters', () => {
  it('puts a missing or unrecognised value under unknown, never under user', () => {
    expect(
      splitStarters([
        { invokedBy: 'user', count: 3 },
        { invokedBy: 'agent', count: 5 },
        { invokedBy: 'unverified', count: 2 },
        { invokedBy: null, count: 7 },
        { invokedBy: 'human', count: 1 },
      ])
    ).toEqual({ user: 3, agent: 5, unverified: 2, unknown: 8 });
  });
});

describe('personShare', () => {
  it('is user ÷ (user + agent): unverified runs never count as a person’s', () => {
    expect(personShare({ user: 1, agent: 3, unverified: 100, unknown: 50 })).toBe(0.25);
  });

  it('is null when nothing says who started the runs', () => {
    expect(personShare({ user: 0, agent: 0, unverified: 4, unknown: 9 })).toBeNull();
  });
});

describe('starterNote', () => {
  it('names every run left out of the share', () => {
    expect(starterNote({ user: 1, agent: 1, unverified: 2, unknown: 1200 })).toBe(
      '; 2 unverified and 1,200 with no record of who started them left out'
    );
    expect(starterNote({ user: 1, agent: 1, unverified: 0, unknown: 0 })).toBe('');
  });
});
