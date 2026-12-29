/** @jest-environment node */
import { createEventClient } from '../event-client';
import { type EventOutbox } from '../event-outbox';
import { finishWork, track } from '../in-progress';

const LONG = 60_000;
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** The time finishWork(LONG) takes, on the fake clock. */
async function timeToFinish(): Promise<number> {
  const start = Date.now();
  let took = -1;
  void finishWork(LONG).then(() => (took = Date.now() - start));
  await jest.advanceTimersByTimeAsync(LONG);
  return took;
}

describe('finishWork', () => {
  it('waits for tracked work, failed work and work it starts in turn', async () => {
    void track(later(10).then(() => void track(later(20))));
    track(later(5).then(() => Promise.reject(new Error('x')))).catch(() => {});
    expect(await timeToFinish()).toBe(30);
  });

  it('gives up at the limit', async () => {
    void track(later(LONG * 2));
    expect(await timeToFinish()).toBe(LONG);
    await jest.advanceTimersByTimeAsync(LONG);
  });

  it('waits until a usage event is saved, not until it is sent', async () => {
    const save = jest.fn(() => later(50) as Promise<void>);
    const fetchImpl = jest.fn(() => new Promise<Response>(() => {}));
    const client = createEventClient({
      url: 'https://dash.example/api/events',
      token: 't',
      outbox: { save } as unknown as EventOutbox,
      fetchImpl,
      log: jest.fn(),
    });
    void client.send({
      params: {
        skillName: 'plan-quick',
        kind: 'skill_invocation',
        duration: 0.2,
        status: 'SUCCESS',
        actorType: 'AGENT',
      },
      mcpMethod: 'prompts/get',
    });
    expect(await timeToFinish()).toBe(50);
    expect(fetchImpl).toHaveBeenCalled();
  });
});
