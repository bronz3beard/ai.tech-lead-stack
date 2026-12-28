/**
 * Which model an eval runs on: the one asked for, else a cloud model with a
 * key, else the strongest model in Ollama on this computer. Neither a key nor
 * Ollama is required: with none of them there is a warning and no run.
 */
import { spawnSync } from 'node:child_process';
import { isIPv6 } from 'node:net';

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

const isLoaded = (run: Ollama, name: string) =>
  rows(run(['ps'])).some(([n]) => n === name);

/** Loads the model unless it is loaded; false when it does not fit or fails.
 * Nothing here stops a model: the developer may be using it. */
function load(run: Ollama, name: string, say: (line: string) => void) {
  if (isLoaded(run, name)) return true;
  say(`Loading ${name} in Ollama. A large model can take minutes.`);
  return run(['run', name, '']) !== null && isLoaded(run, name);
}

/** OLLAMA_HOST as an address. Like Ollama itself: without a scheme, the host
 * and the port may each be missing. */
const address = () => {
  const host = (process.env.OLLAMA_HOST ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace('0.0.0.0', 'localhost');
  if (/^https?:\/\//.test(host)) return `${host}/v1`;
  const [, name, port = '11434', folder = ''] =
    /^(.*?)(?::(\d+))?(\/.*)?$/.exec(isIPv6(host) ? `[${host}]` : host)!;
  return `http://${name || 'localhost'}:${port}${folder}/v1`;
};

/** The model to use, or null when there is none. For a local one it also sets
 * the settings the rest of the toolbox reads, for this process only. */
export function evalModel({
  wanted,
  cloud,
  keys,
  run = ollama,
  say = console.warn,
}: {
  /** `--model`. */
  wanted?: string;
  /** The first cloud model that has a key. */
  cloud?: string;
  /** Names of the keys that would give one. */
  keys: string;
  run?: Ollama;
  say?: (line: string) => void;
}): { id: string; isLocal: boolean } | null {
  // An unset shell variable must not turn a free run into a paid one.
  if (wanted !== undefined && !wanted.trim())
    throw new Error('--model needs a name.');
  if (cloud && (!wanted || wanted === cloud))
    return { id: cloud, isLocal: false };
  if (!wanted)
    say(`Warning: no API key is set (${keys}). Trying a model in Ollama.`);
  const found = strongest(run);
  const choice = wanted ? found.filter((m) => m.name === wanted) : found;
  if (wanted && !choice.length)
    throw new Error(
      `${wanted} is not a model here. Set its key, or choose one of: ${found.map((m) => m.name).join(', ') || 'none in Ollama'}.`
    );
  for (const { name, size } of choice) {
    if (!load(run, name, say)) {
      say(
        `Warning: ${name} did not load.${wanted ? '' : ' Trying the next one.'}`
      );
      continue;
    }
    say(
      `Using ${name} (${size} parameters) in Ollama. Choose another with --model <name>.`
    );
    process.env.LOCAL_MODEL_ENDPOINT = address();
    process.env.LOCAL_MODEL_NAME = name;
    const context = rows(run(['ps']))
      .find(([n]) => n === name)
      ?.find((c) => /^\d{4,}$/.test(c));
    if (context) process.env.LOCAL_MODEL_CONTEXT_TOKENS = context;
    // A value from the settings may be for another model.
    else delete process.env.LOCAL_MODEL_CONTEXT_TOKENS;
    return { id: name, isLocal: true };
  }
  say(
    'Warning: no model could be used, so nothing was measured. That is fine: this check is optional.'
  );
  return null;
}

/** Thinking off where the model allows it: an eval needs the answer only. */
export const quickAnswer = {
  openai: {
    reasoningEffort: 'none',
    forceReasoning: true,
    systemMessageMode: 'system',
  },
} as const;
