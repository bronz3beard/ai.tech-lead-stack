import { startUpdateCheck } from '../update-notice';

const URL_SET = 'https://api.example.com/releases/tags/desktop';
const DOWNLOAD =
  'https://example.com/releases/download/desktop/tech-lead-stack.mcpb';

const release = (name: string, download = DOWNLOAD) => ({
  name,
  assets: [{ name: 'tech-lead-stack.mcpb', browser_download_url: download }],
});

const answering = (body: unknown, ok = true) =>
  jest.fn(async () => ({ ok, json: async () => body }));

const check = (
  fetcher: ReturnType<typeof answering>,
  url: string | undefined = URL_SET
) =>
  startUpdateCheck({
    url,
    version: '3.2.2',
    fetcher: fetcher as unknown as typeof fetch,
  });

describe('startUpdateCheck', () => {
  it.each([undefined, ''])(
    'asks nothing when the address is %p',
    async (url) => {
      const fetcher = answering(release('Claude Desktop download v9.0.0'));
      const updates = startUpdateCheck({
        url,
        version: '3.2.2',
        fetcher: fetcher as unknown as typeof fetch,
      });
      expect(await updates.take()).toBe('');
      expect(fetcher).not.toHaveBeenCalled();
    }
  );

  it('names a newer version and its download, once', async () => {
    const fetcher = answering(release('Claude Desktop download v3.10.0'));
    const updates = check(fetcher);
    expect(await updates.take()).toBe(
      `\n\nA newer version (3.10.0) is out. Download it and double-click the file: ${DOWNLOAD}`
    );
    expect(await updates.take()).toBe('');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('gives up on a slow answer', () => {
    const fetcher = answering(release('Claude Desktop download v9.0.0'));
    check(fetcher);
    expect(fetcher).toHaveBeenCalledWith(URL_SET, {
      signal: expect.any(AbortSignal),
    });
  });

  it.each([
    ['the same version', answering(release('Claude Desktop download v3.2.2'))],
    ['an older version', answering(release('Claude Desktop download v3.1.9'))],
    ['a title with no version', answering(release('Downloads'))],
    ['an error answer', answering({ message: 'Not Found' }, false)],
    ['an unexpected body', answering([1, 2])],
    [
      'a download that is not https',
      answering(release('Claude Desktop download v9.0.0', 'file:///tmp/x')),
    ],
    [
      'no network',
      jest.fn(async () => {
        throw new Error('offline');
      }),
    ],
  ])('says nothing for %s', async (_label, fetcher) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await check(fetcher as ReturnType<typeof answering>).take()).toBe(
      ''
    );
  });
});
