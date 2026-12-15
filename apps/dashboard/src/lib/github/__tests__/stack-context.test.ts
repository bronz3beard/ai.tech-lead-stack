import { GitHubClient } from '../client';

const client = new GitHubClient({ owner: 'o', repo: 'r', accessToken: 't' });
const reply = (body: unknown) => ({ ok: true, json: async () => body });

describe('GitHubClient stack context', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  it('lists the files of the default branch from the git tree', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      reply({
        truncated: false,
        tree: [
          { path: 'go.mod', type: 'blob' },
          { path: 'svc', type: 'tree' },
          { path: 'svc/main.go', type: 'blob' },
        ],
      })
    );
    await expect(client.listFiles()).resolves.toEqual([
      'go.mod',
      'svc/main.go',
    ]);
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe(
      'https://api.github.com/repos/o/r/git/trees/HEAD?recursive=1'
    );
  });

  it('refuses a truncated tree rather than undercount', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(
      reply({ truncated: true, tree: [] })
    );
    await expect(client.listFiles()).rejects.toThrow(/truncated/);
  });

  it('builds the shared stack context, not a package.json read', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(
        reply({
          truncated: false,
          tree: [
            { path: 'go.mod', type: 'blob' },
            { path: 'main.go', type: 'blob' },
          ],
        })
      )
      .mockResolvedValueOnce(
        reply({ content: Buffer.from('module m').toString('base64') })
      );
    await expect(client.stackContext()).resolves.toBe(
      'stack: Go 1 file (not scanned)\n\n### go.mod\n```\nmodule m\n```'
    );
  });
});
