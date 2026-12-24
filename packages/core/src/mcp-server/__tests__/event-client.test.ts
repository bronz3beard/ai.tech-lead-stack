/**
 * @jest-environment node
 */
import {
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  checkEventsToken,
  createEventClient,
  eventClientFromEnv,
  resolveEventsUrl,
  type McpEvent,
} from '../event-client';
import { outboxFor } from '../event-outbox';

const URL = 'https://dash.example/api/events';
const TOKEN = 'tls_secret_token_value';
const event: McpEvent = {
  params: {
    skillName: 'plan-quick',
    kind: 'skill_invocation',
    duration: 0.2,
    status: 'SUCCESS',
    actorType: 'AGENT',
  },
  mcpMethod: 'prompts/get',
};
const reply = (status: number) =>
  Promise.resolve(new Response(null, { status }));

let home: string;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'tls-events-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const folder = () =>
  path.join(home, '.tech-lead-stack', 'events', 'dash.example');
const waitingFiles = () =>
  readdirSync(folder()).filter((name) => name.endsWith('.json'));

/** The resend runs on its own; waits until it has done what is expected. */
async function settled(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  expect(done()).toBe(true);
}

function setup(...statuses: Array<number | Error>) {
  const fetchImpl = jest.fn();
  for (const s of statuses) {
    fetchImpl.mockImplementationOnce(() =>
      s instanceof Error ? Promise.reject(s) : reply(s)
    );
  }
  const log = jest.fn();
  const sleep = jest.fn().mockResolvedValue(undefined);
  const client = createEventClient({
    url: URL,
    token: TOKEN,
    outbox: outboxFor(URL, home),
    fetchImpl,
    sleep,
    log,
  });
  const bodies = () =>
    fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body));
  /** Sends the event and waits for the server's answer. */
  const stored = async () => (await client.send(event)).stored;
  return { client, stored, fetchImpl, log, sleep, bodies };
}

describe('createEventClient', () => {
  it('posts the event with the token and the MCP method', async () => {
    const { stored, fetchImpl, bodies } = setup(201);

    expect(await stored()).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(URL);
    expect(init.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(bodies()[0]).toMatchObject({
      mcpMethod: 'prompts/get',
      skillName: 'plan-quick',
    });
    expect(bodies()[0]).not.toHaveProperty('actorType');
  });

  it('counts a duplicate answer as stored', async () => {
    expect(await setup(200).stored()).toBe(true);
  });

  it('retries a 5xx or a network error twice with the same eventId', async () => {
    const { stored, fetchImpl, bodies, sleep } = setup(
      503,
      new Error('ECONNRESET'),
      201
    );

    expect(await stored()).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(new Set(bodies().map((b) => b.eventId)).size).toBe(1);
    expect(sleep.mock.calls).toEqual([[200], [400]]);
  });

  it('keeps the event after three failures, with one stderr line', async () => {
    const { stored, fetchImpl, log } = setup(500, 502, 503);

    expect(await stored()).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('kept to send later');
  });

  it.each([400, 401, 403, 429])(
    'does not retry a %i, and never logs the token',
    async (status) => {
      const { stored, fetchImpl, log } = setup(status);

      expect(await stored()).toBe(false);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).not.toContain(TOKEN);
    }
  );

  it('answers before a slow server does, with the event safe on disk', async () => {
    const client = createEventClient({
      url: URL,
      token: TOKEN,
      outbox: outboxFor(URL, home),
      fetchImpl: () => new Promise(() => {}),
    });

    await client.send(event);

    expect(waitingFiles()).toHaveLength(1);
  });

  it('leaves no file for an event the server stored, and notes when', async () => {
    await setup(201).stored();

    expect(waitingFiles()).toEqual([]);
    const last = await outboxFor(URL, home).lastStored();
    expect(Date.now() - last!.getTime()).toBeLessThan(10_000);
  });

  it.each([
    [401, 1],
    [403, 1],
    [429, 1],
    [400, 0],
  ])('after a %i keeps %i event', async (status, kept) => {
    await setup(status).stored();

    expect(waitingFiles()).toHaveLength(kept);
  });

  it('sends a kept event with the next one, same id, saying when it happened', async () => {
    const down = setup(500, 500, 500);
    await down.stored();
    const hourAgo = new Date(Date.now() - 3_600_000);
    utimesSync(path.join(folder(), waitingFiles()[0]), hourAgo, hourAgo);

    const up = setup(201, 201);
    await up.stored();
    await settled(() => waitingFiles().length === 0);

    const [, late] = up.bodies();
    expect(late.eventId).toBe(down.bodies()[0].eventId);
    expect(late.metadata.occurredAt).toBe(hourAgo.toISOString());
    expect(waitingFiles()).toEqual([]);
  });

  it('sends the rest when the server cannot take one of them', async () => {
    const outbox = outboxFor(URL, home);
    const body = JSON.stringify({ skillName: 'x' });
    for (const [i, id] of ['bad', 'good'].entries()) {
      await outbox.save(id, body);
      const at = new Date(Date.now() - 3_600_000 + i * 1000);
      utimesSync(path.join(folder(), `${id}.json`), at, at);
    }

    await setup(201, 503, 201).stored();
    await settled(() => waitingFiles().length === 1);

    expect(waitingFiles()).toEqual(['bad.json']);
  });

  it('sends at most 20 waiting events at a time', async () => {
    const outbox = outboxFor(URL, home);
    const hourAgo = new Date(Date.now() - 3_600_000);
    for (let i = 0; i < 25; i++) {
      await outbox.save(`e${i}`, '{}');
      utimesSync(path.join(folder(), `e${i}.json`), hourAgo, hourAgo);
    }

    const up = setup(...Array(30).fill(201));
    await up.stored();
    await settled(() => up.fetchImpl.mock.calls.length >= 21);

    expect(up.fetchImpl).toHaveBeenCalledTimes(21);
    await settled(() => waitingFiles().length === 5);
  });

  it('leaves a young file alone: another server may be sending it', async () => {
    await setup(500, 500, 500).stored();

    const up = setup(201);
    await up.stored();

    expect(up.fetchImpl).toHaveBeenCalledTimes(1);
    expect(waitingFiles()).toHaveLength(1);
  });

  it('still sends when the event cannot be saved to disk', async () => {
    writeFileSync(path.join(home, '.tech-lead-stack'), 'a file, not a folder');
    const { stored, fetchImpl } = setup(201);

    expect(await stored()).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps one folder per metrics server and drops the oldest over the limit', async () => {
    const other = outboxFor('http://localhost:3000/api/events', home, 1);
    await other.save('old', '{}');
    const hourAgo = new Date(Date.now() - 3_600_000);
    utimesSync(
      path.join(home, '.tech-lead-stack/events/localhost_3000/old.json'),
      hourAgo,
      hourAgo
    );
    await other.save('new', '{}');
    await other.prune();

    expect(await other.waiting()).toEqual(['new']);
    expect(await outboxFor(URL, home).waiting()).toEqual([]);
  });
});

describe('resolveEventsUrl', () => {
  it.each([
    ['https://dash.example', 'https://dash.example/api/events'],
    ['https://dash.example/', 'https://dash.example/api/events'],
    ['http://localhost:3000', 'http://localhost:3000/api/events'],
    ['http://127.0.0.1:3000', 'http://127.0.0.1:3000/api/events'],
  ])('%s posts to %s', (base, expected) => {
    expect(resolveEventsUrl(base)).toEqual({ url: expected });
  });

  it.each([
    undefined,
    '',
    'not a url',
    'http://dash.example',
    'ftp://dash.example',
  ])('turns telemetry off for %p', (base) => {
    expect(resolveEventsUrl(base)).toHaveProperty('off');
  });
});

describe('eventClientFromEnv', () => {
  const env = {
    TECH_LEAD_STACK_URL: 'https://dash.example',
    TECH_LEAD_API_KEY: TOKEN,
  };

  it('says once why it is off when the token is missing, and sends nothing', async () => {
    const log = jest.fn();
    const client = eventClientFromEnv(
      { TECH_LEAD_STACK_URL: 'https://dash.example' },
      log
    );

    expect(await (await client.send(event)).stored).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('TECH_LEAD_API_KEY is not set');
  });

  it('never sends under Jest, even with a URL and a token', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const client = eventClientFromEnv({ ...env, NODE_ENV: 'test' }, jest.fn());

    expect(await (await client.send(event)).stored).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe('checkEventsToken (tech-lead-stack doctor)', () => {
  const check = (outcome: number | Error) => {
    const fetchImpl = jest.fn(() =>
      outcome instanceof Error ? Promise.reject(outcome) : reply(outcome)
    );
    return {
      fetchImpl,
      result: checkEventsToken({ url: URL, token: TOKEN, fetchImpl }),
    };
  };

  it('accepts on 204, asking with GET and the token, sending no event', async () => {
    const { fetchImpl, result } = check(204);

    expect(await result).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(URL);
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
  });

  it.each([
    [401, 'unknown, expired or revoked'],
    [403, 'may not send usage events'],
    [405, 'older than this MCP server'],
    [502, 'answered 502'],
  ])('explains a %i without the token', async (status, reason) => {
    const outcome = await check(status).result;

    expect(outcome).toEqual({
      ok: false,
      reason: expect.stringContaining(reason),
    });
    expect(JSON.stringify(outcome)).not.toContain(TOKEN);
  });

  it('says when the metrics server is unreachable', async () => {
    expect(await check(new Error('ECONNREFUSED')).result).toEqual({
      ok: false,
      reason: 'the metrics server is unreachable (ECONNREFUSED)',
    });
  });
});
