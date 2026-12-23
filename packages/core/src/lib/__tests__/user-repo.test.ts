/** @jest-environment node */
import { mkdtemp, rm, writeFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { resolveUserRepo } from '../user-repo';

const resolve = (
  env: NodeJS.ProcessEnv,
  url: string | null,
  projectDir = '/none'
) => resolveUserRepo({ projectDir, env, origin: async () => url });

it("takes the project's .env, then your settings, then origin, else asks", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'user-repo-'));
  const [settings, origin] = [
    { TLS_REPO: 'me/settings' },
    'git@github.com:me/origin.git',
  ];
  expect(await resolve({}, null)).toMatchObject({
    repo: null,
    ask: expect.stringContaining('TLS_REPO'),
  });
  expect(await resolve({}, origin)).toEqual({
    repo: 'me/origin',
    from: 'origin',
  });
  expect(await resolve(settings, origin, dir)).toEqual({
    repo: 'me/settings',
    from: 'your settings',
  });
  await writeFile(path.join(dir, '.env'), 'TLS_REPO="acme/shop"\n');
  expect((await resolve(settings, origin, dir)).repo).toBe('acme/shop');
  await rm(dir, { recursive: true });
  await expect(resolve({ TLS_REPO: 'just-a-name' }, null)).rejects.toThrow(
    'TLS_REPO must be owner/name'
  );
});

it('reads the usual origin forms, keeping a host other than github.com', async () => {
  for (const url of [
    'https://github.com/me/app',
    'ssh://git@github.com:22/me/app.git',
  ])
    expect((await resolve({}, url)).repo).toBe('me/app');
  expect((await resolve({}, 'https://git.example.com/me/app.git')).repo).toBe(
    'git.example.com/me/app'
  );
});
