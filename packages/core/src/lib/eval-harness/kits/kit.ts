/** What the recipes of every language share. */
import path from 'node:path';

/** What an eval is called: `SKILL.md`, `index.ts` and `route.ts` say nothing, so
 * those take the name of their folder. */
export function evalName(file: string) {
  const { dir, name } = path.posix.parse(file);
  const isPlain = /^(?:SKILL|index|route)$/.test(name);
  const own = isPlain ? path.posix.basename(dir) : name;
  return own.replace(/[^\w.-]/g, '') || name;
}
