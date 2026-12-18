import { actorWhere, classifyActor, splitActors } from '../actor';

describe('classifyActor', () => {
  it('maps the two stamped values', () => {
    expect(classifyActor('HUMAN')).toBe('human');
    expect(classifyActor('AGENT')).toBe('agent');
  });

  it('never guesses: missing or unrecognised values are unknown, not human', () => {
    for (const value of [null, undefined, '', 'USER', 'human', 'agent']) {
      expect(classifyActor(value)).toBe('unknown');
    }
  });
});

describe('actorWhere', () => {
  it('selects the stamped value for human and agent', () => {
    expect(actorWhere('human')).toEqual({ actorType: 'HUMAN' });
    expect(actorWhere('agent')).toEqual({ actorType: 'AGENT' });
  });

  it('selects exactly the rows classifyActor calls unknown', () => {
    expect(actorWhere('unknown')).toEqual({
      OR: [{ actorType: null }, { actorType: { notIn: ['HUMAN', 'AGENT'] } }],
    });
  });
});

describe('splitActors', () => {
  it('sums counts per actor, putting unrecognised values in unknown', () => {
    expect(
      splitActors([
        { actorType: 'HUMAN', count: 2 },
        { actorType: 'AGENT', count: 5 },
        { actorType: null, count: 1 },
        { actorType: 'USER', count: 3 },
      ])
    ).toEqual({ human: 2, agent: 5, unknown: 4 });
  });
});
