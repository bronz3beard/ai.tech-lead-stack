/**
 * Tells the person once that a newer download is out. For installs that cannot
 * update themselves (the Claude Desktop extension); off unless an address is
 * given. One request per start, and nothing about the person is sent with it.
 */
import { z } from 'zod';

const TIMEOUT_MS = 2000;

const RELEASE = z.object({
  name: z.string(),
  assets: z.array(
    z.object({ name: z.string(), browser_download_url: z.string() })
  ),
});

const VERSION = /\bv?(\d+)\.(\d+)\.(\d+)/;

const parts = (text: string): number[] | null => {
  const found = VERSION.exec(text);
  return found ? found.slice(1).map(Number) : null;
};

const isNewer = (latest: number[], own: number[]): boolean => {
  const at = latest.findIndex((part, i) => part !== own[i]);
  return at >= 0 && latest[at]! > own[at]!;
};

async function noticeFor(options: {
  url: string;
  version: string;
  fetcher: typeof fetch;
}): Promise<string> {
  const response = await options.fetcher(options.url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) return '';
  const release = RELEASE.parse(await response.json());
  const latest = parts(release.name);
  const own = parts(options.version);
  const download = release.assets.find((asset) =>
    asset.name.endsWith('.mcpb')
  )?.browser_download_url;
  if (!latest || !own || !isNewer(latest, own)) return '';
  if (!download?.startsWith('https://')) return '';
  return `\n\nA newer version (${latest.join('.')}) is out. Download it and double-click the file: ${download}`;
}

export function startUpdateCheck(options: {
  url: string | undefined;
  version: string;
  fetcher?: typeof fetch;
}): { take(): Promise<string> } {
  const { url, version, fetcher = fetch } = options;
  let pending: Promise<string> | null = url
    ? noticeFor({ url, version, fetcher }).catch((error: unknown) => {
        // The check is a courtesy: the answer it rides on must still go out.
        console.error(
          `[tls] could not check for a newer version: ${error instanceof Error ? error.message : String(error)}`
        );
        return '';
      })
    : null;
  return {
    async take() {
      const notice = pending;
      pending = null;
      return (await notice) ?? '';
    },
  };
}
