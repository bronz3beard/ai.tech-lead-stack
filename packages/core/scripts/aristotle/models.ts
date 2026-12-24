/** Model access for the Aristotle eval: loads the repo's .env and finds keys. */
import { MODELS } from '../../src/lib/ai/constants';
import { createModel, providerOf } from '../../src/lib/ai/model-registry';
import { keyFor, slotForModel } from '../../src/lib/ai/model-resolver';
import type { LanguageModel } from 'ai';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { findRepoRoot } from '../../src/lib/skills/repo-root';

const ROOT_ENV = resolve(findRepoRoot(), '.env');
// Never overrides a variable that is already set; CI has no .env file.
if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);

/** Tried in this order; the first one with a key is the tutor. */
export const DEFAULT_MODELS = [MODELS.GEMINI, MODELS.CLAUDE, MODELS.OPENAI];

/** The model named by LOCAL_MODEL_NAME, served at LOCAL_MODEL_ENDPOINT, needs no key. */
const isLocal = (modelId: string) => providerOf(modelId) === 'local';

export function hasKey(modelId: string): boolean {
  if (isLocal(modelId)) return true;
  try {
    keyFor(slotForModel(modelId));
    return true;
  } catch {
    // keyFor throws when no key is configured for that provider.
    return false;
  }
}

export function buildModel(modelId: string): LanguageModel {
  const key = isLocal(modelId) ? '' : keyFor(slotForModel(modelId));
  return createModel(modelId, key);
}

/**
 * A second model from a different vendor than `modelId`, with a key: a judge
 * from the same vendor would share its blind spots.
 */
export function pickOtherVendor(modelId: string): string | undefined {
  return DEFAULT_MODELS.find(
    (id) => providerOf(id) !== providerOf(modelId) && hasKey(id)
  );
}
