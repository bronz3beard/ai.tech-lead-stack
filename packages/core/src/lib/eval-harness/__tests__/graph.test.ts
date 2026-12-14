import { scoreTouchpoints } from '../graph';
import { ladderV1 as ladder, touchpoint } from './fixtures/inputs';

const chat = touchpoint();
const controls = [
  {
    id: 'CL-EVAL:x',
    rung: 'CL-EVAL',
    file: null,
    evidence: 'e',
    attachedTo: [chat.id],
  },
];

describe('scoreTouchpoints', () => {
  const score = (over: Partial<Parameters<typeof scoreTouchpoints>[0]>) =>
    scoreTouchpoints({
      touchpoints: [chat],
      controls,
      ladder,
      findings: [{ id: 'f', severity: 'high' }],
      edges: [{ from: 'f', to: chat.id }],
      unknown: [],
      ...over,
    })[0];

  it('scores from same-rung controls and joined findings (2 × 4 × ¾ = 6)', () => {
    expect(score({})).toMatchObject({
      present: ['CL-EVAL'],
      requirements: { required: ['CL-TYPE', 'CL-GATE', 'CL-EVAL', 'CL-JUDGE'] },
      score: { exposure: 3, coverage: 0.25, priority: 6, lowerBound: false },
    });
  });
});
