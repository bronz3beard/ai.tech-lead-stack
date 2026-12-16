import dotenv from 'dotenv';

export const MODEL_CLASSES = ['small', 'mid', 'large'];
const KEY = 'LOCAL_MODEL_CLASS';

/**
 * Same order as the MCP server (packages/core/src/mcp-server/config.ts): the
 * first source that defines the key wins, even when blank. The cwd .env is
 * never read: it belongs to the user's app. The --model-class flag goes first.
 * scripts/__tests__/model-class-parity.test.mjs checks all copies agree.
 */
export function resolveModelClass({ flag, env, stackEnvText, homeEnvText }) {
  const sources = [
    ['flag', flag],
    ['env', env],
    ['stack-env', stackEnvText == null ? undefined : dotenv.parse(stackEnvText)[KEY]],
    ['home-env', homeEnvText == null ? undefined : dotenv.parse(homeEnvText)[KEY]],
  ];
  const hit = sources.find(([, value]) => value !== undefined);
  if (!hit) return { modelClass: null, source: 'none' };
  const value = hit[1].trim().toLowerCase();
  if (value === '') return { modelClass: null, source: hit[0] };
  if (!MODEL_CLASSES.includes(value)) {
    throw new Error(`${KEY}: "${hit[1]}" is not a class. Use ${MODEL_CLASSES.join(', ')}.`);
  }
  return { modelClass: value, source: hit[0] };
}
