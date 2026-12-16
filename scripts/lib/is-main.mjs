import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * True when the module at `moduleUrl` is the script node was started with.
 * Compares real paths, so a start through a symlink (macOS /tmp, a linked
 * checkout) still runs the script instead of exiting 0 with no output.
 * Usage: `if (isMain(import.meta.url)) { ... }`
 */
export function isMain(moduleUrl) {
  if (!process.argv[1]) return false;
  try {
    return (
      realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl))
    );
  } catch {
    return false; // argv[1] is not a file, e.g. an argument to `node -e`
  }
}
