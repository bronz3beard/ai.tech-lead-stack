/**
 * The model class that picks eval-harness's mode (LR3): `small` ⇒ scripts only;
 * `mid`, `large` or unset ⇒ full. Same order as `mcp-server/config.ts:18-31` and
 * `scripts/retro/model-class.mjs` (not imported, plan R-3): the first source
 * that defines the key wins, even blank. The cwd `.env` is never read.
 * `scripts/__tests__/model-class-parity.test.mjs` checks all copies agree.
 */
import dotenv from 'dotenv';

import { minModelClassEnum } from '../skills/frontmatter-schema';

const KEY = 'LOCAL_MODEL_CLASS';
const CLASSES = minModelClassEnum.options;
type ModelClass = (typeof CLASSES)[number];

export function resolveModelClass({
  flag,
  env,
  stackEnvText,
  homeEnvText,
}: {
  flag?: string;
  env?: string;
  stackEnvText?: string;
  homeEnvText?: string;
}): {
  modelClass: ModelClass | null;
  source: 'flag' | 'env' | 'stack-env' | 'home-env' | 'none';
  mode: 'script-only' | 'full';
} {
  const fromEnv = (text: string | undefined) =>
    text === undefined ? undefined : dotenv.parse(text)[KEY];
  const sources = [
    ['flag', flag],
    ['env', env],
    ['stack-env', fromEnv(stackEnvText)],
    ['home-env', fromEnv(homeEnvText)],
  ] as const;
  const hit = sources.find(([, value]) => value !== undefined);
  if (!hit) return { modelClass: null, source: 'none', mode: 'full' };
  const value = hit[1]!.trim().toLowerCase();
  if (value === '') return { modelClass: null, source: hit[0], mode: 'full' };
  const parsed = minModelClassEnum.safeParse(value);
  if (!parsed.success)
    throw new Error(
      `${KEY}: "${hit[1]}" is not a class. Use ${CLASSES.join(', ')}.`
    );
  const mode = parsed.data === 'small' ? 'script-only' : 'full';
  return { modelClass: parsed.data, source: hit[0], mode };
}
