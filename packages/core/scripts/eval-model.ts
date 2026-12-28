/** The local Ollama models an eval can run on, strongest first. */
import { spawnSync } from 'node:child_process';

/** Runs `ollama <args>`; null when it is missing, not running or failed. */
export type Ollama = (args: string[]) => string | null;
const LOAD_MINUTES = 10;
export const ollama: Ollama = (args) => {
  const run = spawnSync('ollama', args, {
    encoding: 'utf8',
    timeout: LOAD_MINUTES * 60_000,
  });
  return run.status === 0 ? run.stdout : null;
};

const rows = (table: string | null) =>
  (table ?? '')
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '')
    .map((line) => line.trim().split(/\s{2,}/));
const UNIT: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/** The models here that answer text, most parameters first. The size of the
 * file would be wrong: it depends on how far a model is compressed. */
export function strongest(run: Ollama): { name: string; size: string }[] {
  return rows(run(['ls']))
    .flatMap(([name, , disk = '']) => {
      // Ollama's own cloud models have no size here.
      if (!/\d/.test(disk)) return [];
      const about = run(['show', name]) ?? '';
      const [, n, unit] =
        /^\s*parameters\s+([\d.]+)([KMBT])/m.exec(about) ?? [];
      if (!n || !/^\s*completion\s*$/m.test(about)) return [];
      return [{ name, size: n + unit, count: Number(n) * UNIT[unit] }];
    })
    .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
    .map(({ name, size }) => ({ name, size }));
}
