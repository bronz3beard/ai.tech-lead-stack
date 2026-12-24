/**
 * @jest-environment node
 */
import {
  checkEventsToken,
  createEventClient,
  eventClientFromEnv,
  resolveEventsUrl,
  type McpEvent,
} from '../event-client';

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
    fetchImpl,
    sleep,
    log,
  });
  const bodies = () =>
    fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body));
  return { client, fetchImpl, log, sleep, bodies };
}

describe('createEventClient', () => {
  it('posts the event with the token and the MCP method', async () => {
    const { client, fetchImpl, bodies } = setup(201);

    expect(await client.send(event)).toBe(true);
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
    expect(await setup(200).client.send(event)).toBe(true);
  });

  it('retries a 5xx or a network error twice with the same eventId', async () => {
    const { client, fetchImpl, bodies, sleep } = setup(
      503,
      new Error('ECONNRESET'),
      201
    );

    expect(await client.send(event)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(new Set(bodies().map((b) => b.eventId)).size).toBe(1);
    expect(sleep.mock.calls).toEqual([[200], [400]]);
  });

  it('drops the event after three failures, with one stderr line', async () => {
    const { client, fetchImpl, log } = setup(500, 502, 503);

    expect(await client.send(event)).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('not recorded');
  });

  it.each([400, 401, 403, 429])(
    'does not retry a %i, and never logs the token',
    async (status) => {
      const { client, fetchImpl, log } = setup(status);

      expect(await client.send(event)).toBe(false);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0][0]).not.toContain(TOKEN);
    }
  );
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

    expect(await client.send(event)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('TECH_LEAD_API_KEY is not set');
  });

  it('never sends under Jest, even with a URL and a token', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const client = eventClientFromEnv({ ...env, NODE_ENV: 'test' }, jest.fn());

    expect(await client.send(event)).toBe(false);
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
