import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

// Usage events that are not stored by the metrics server yet, one file each, in
// ~/.tech-lead-stack/events/<server>/. An event is saved here before it is sent
// and removed once the server has it, so a server that is down, a token that
// expired or an editor that closes does not lose it. Several MCP servers share
// the folder: a file sent twice is stored once, by its eventId.

/** The oldest files go first when the metrics server is away for very long. */
const MAX_WAITING = 5_000;
const LAST_STORED = 'last-stored';

export type EventOutbox = {
  /** Resolves once the event is on disk. Rejects when it cannot be written. */
  save(eventId: string, body: string): Promise<void>;
  /** The server has this event (or never will take it): forget it. */
  remove(eventId: string): Promise<void>;
  /** Notes that the server stored an event just now, for `doctor`. */
  markStored(): Promise<void>;
  /** Ids saved more than `minAgeMs` ago, oldest first. */
  waiting(minAgeMs?: number): Promise<string[]>;
  /** The saved body and when it was saved, or null when it is gone. */
  read(eventId: string): Promise<{ body: string; savedAt: Date } | null>;
  /** When the server last stored an event from this computer. */
  lastStored(): Promise<Date | null>;
  /** Drops the oldest files over the limit. */
  prune(): Promise<void>;
};

/** One folder per metrics server, so events meant for one never reach another. */
export function outboxFor(
  eventsUrl: string,
  home = os.homedir(),
  maxWaiting = MAX_WAITING
): EventOutbox {
  const dir = path.join(
    home,
    '.tech-lead-stack',
    'events',
    new URL(eventsUrl).host.replace(/[^a-zA-Z0-9.-]/g, '_')
  );
  const fileOf = (eventId: string) => path.join(dir, `${eventId}.json`);
  const marker = path.join(dir, LAST_STORED);
  // `mtime` is rounded to the nearest millisecond, so it can be later than now.
  const savedAt = (file: string) =>
    stat(file).then(
      (s) => new Date(Math.floor(s.mtimeMs)),
      () => null
    );

  const waiting = async (minAgeMs = 0) => {
    const names = await readdir(dir).catch(() => [] as string[]);
    const files = await Promise.all(
      names
        .filter((name) => name.endsWith('.json'))
        .map(async (name) => ({
          id: name.slice(0, -'.json'.length),
          at: await savedAt(path.join(dir, name)),
        }))
    );
    const limit = Date.now() - minAgeMs;
    return files
      .flatMap(({ id, at }) =>
        at && at.getTime() <= limit ? [{ id, at: at.getTime() }] : []
      )
      .sort((a, b) => a.at - b.at)
      .map(({ id }) => id);
  };
  const remove = (eventId: string) => rm(fileOf(eventId), { force: true });

  return {
    waiting,
    remove,
    async save(eventId, body) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      // Renamed into place, so another server never reads half a file.
      const partial = `${fileOf(eventId)}.partial`;
      await writeFile(partial, body, { mode: 0o600 });
      await rename(partial, fileOf(eventId));
    },
    async markStored() {
      const now = new Date();
      await utimes(marker, now, now).catch(async () => {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        await writeFile(marker, '', { mode: 0o600 });
      });
    },
    async read(eventId) {
      const at = await savedAt(fileOf(eventId));
      const body = await readFile(fileOf(eventId), 'utf8').catch(() => null);
      return at && body !== null ? { body, savedAt: at } : null;
    },
    lastStored: () => savedAt(marker),
    async prune() {
      const ids = await waiting();
      await Promise.all(
        ids.slice(0, Math.max(0, ids.length - maxWaiting)).map(remove)
      );
    },
  };
}
