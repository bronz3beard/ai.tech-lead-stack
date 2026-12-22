/**
 * One embedding build per project at a time, across every MCP server process
 * on the machine: the lock is a file in the project's index folder holding
 * { pid, token, at }. The holder touches it every HEARTBEAT_MS.
 *
 * A lock is taken over when its owner is gone: its pid no longer exists, the
 * pid is this process (only the build this process registered for the
 * project may hold it, so a lock with our pid at acquire time is a
 * leftover), it has not been touched for LOCK_STALE_MS (a hung build, or a
 * pid reused by another program), or it was never written past creation.
 * Takeover moves the file aside with an atomic rename and checks what it
 * moved, so a fresh lock taken in between is never deleted.
 *
 * The same protocol as src/install/lock.mjs, kept as a small copy: TS files
 * that Jest loads must not import `.mjs` (AGENTS.md), and that lock guards a
 * different resource at a fixed path.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';

/** A writer creates the file and writes its pid in the same instant. */
const EMPTY_LOCK_GRACE_MS = 2_000;
/** How often a running build touches its lock. */
const HEARTBEAT_MS = 30_000;
/** A lock untouched this long is stale even when its pid is alive. */
export const LOCK_STALE_MS = 5 * 60_000;

export interface HeldLock {
  /** Removes the lock only if it is still this acquisition's. */
  release: () => Promise<void>;
  /** True while the lock is still ours; check before writing results. */
  verify: () => Promise<boolean>;
}

export type LockAttempt = { lock: HeldLock } | { heldBy: number | null };

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

function parse(content: string | null): { pid?: unknown; token?: unknown } {
  try {
    const value: unknown = JSON.parse(content ?? '');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

const pidOf = (content: string | null): number | null => {
  const pid = parse(content).pid;
  return typeof pid === 'number' && Number.isInteger(pid) ? pid : null;
};

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

async function ownerGone(file: string, content: string): Promise<boolean> {
  const age = await fs
    .stat(file)
    .then((s) => Date.now() - s.mtimeMs)
    .catch(() => 0);
  const pid = pidOf(content);
  if (pid === null) return age > EMPTY_LOCK_GRACE_MS;
  return pid === process.pid || !pidAlive(pid) || age > LOCK_STALE_MS;
}

/**
 * Removes the lock at `file` only if `shouldRemove` holds for the lock
 * actually there, checked after moving it aside atomically.
 */
async function removeIf(
  file: string,
  shouldRemove: (content: string | null) => boolean
): Promise<void> {
  const claim = `${file}.claim.${process.pid}.${crypto.randomUUID()}`;
  try {
    await fs.rename(file, claim);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  if (!shouldRemove(await readText(claim))) {
    // Not ours to remove: put it back unless someone took the slot meanwhile.
    await fs.link(claim, file).catch(() => undefined);
  }
  await fs.rm(claim, { force: true });
}

/** Takes the lock, or names the pid that holds it (null when unreadable). */
export async function tryAcquireBuildLock(file: string): Promise<LockAttempt> {
  const token = crypto.randomUUID();
  const isOurs = (content: string | null) => {
    const lock = parse(content);
    return lock.pid === process.pid && lock.token === token;
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await fs.open(file, 'wx');
      try {
        await handle.writeFile(
          JSON.stringify({
            pid: process.pid,
            token,
            at: new Date().toISOString(),
          })
        );
      } finally {
        await handle.close();
      }
      const verify = async () => isOurs(await readText(file));
      const heartbeat = setInterval(() => {
        void verify()
          .then((ours) => {
            if (!ours) return;
            const now = new Date();
            return fs.utimes(file, now, now);
          })
          .catch(() => undefined); // the next beat or the build's verify() tells
      }, HEARTBEAT_MS);
      heartbeat.unref();
      return {
        lock: {
          release: async () => {
            clearInterval(heartbeat);
            await removeIf(file, isOurs);
          },
          verify,
        },
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const content = await readText(file);
      if (content === null) continue; // released between our open and read
      if (attempt > 0 || !(await ownerGone(file, content))) {
        return { heldBy: pidOf(content) };
      }
      await removeIf(file, (moved) => moved === content);
    }
  }
  return { heldBy: pidOf(await readText(file)) };
}
