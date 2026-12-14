import { priorityText } from '../report';

describe('priorityText', () => {
  it('prints a lower bound with its unknown inputs, an exact value bare', () => {
    const p = {
      priority: 4,
      lowerBound: true,
      unknownInputs: ['exposure:clean-code'],
    };
    expect(priorityText(p)).toBe('≥ 4 (unknown: exposure:clean-code)');
    expect(priorityText({ ...p, priority: 1 / 3, lowerBound: false })).toBe(
      '0.33'
    );
  });
});
