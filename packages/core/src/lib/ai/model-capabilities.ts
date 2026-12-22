import { providerOf, vendorModel, type ModelOptions } from './model-registry';

export interface ModelCapabilities {
  supportsStructuredOutput: boolean;
  supportsToolCalling: boolean;
  supportsPromptCache: boolean;
}

const CAPABILITIES_BY_ID: Record<string, Partial<ModelCapabilities>> = {
  // specific models that might lack capabilities e.g. o1-preview
  'o1-preview': {
    supportsStructuredOutput: false,
    supportsToolCalling: false,
    supportsPromptCache: false,
  },
  'o1-mini': {
    supportsStructuredOutput: false,
    supportsToolCalling: false,
    supportsPromptCache: false,
  },
};

const CAPABILITIES_BY_FAMILY: Record<string, Partial<ModelCapabilities>> = {
  anthropic: {
    supportsStructuredOutput: true,
    supportsToolCalling: true,
    supportsPromptCache: true,
  },
  google: {
    supportsStructuredOutput: true,
    supportsToolCalling: true,
    supportsPromptCache: true,
  },
  openai: {
    supportsStructuredOutput: true,
    supportsToolCalling: true,
    supportsPromptCache: false,
  },
};

/**
 * Returns the capabilities of a given model ID.
 * Falls back to family-level capabilities if the specific ID is not listed.
 * With `anyVendor` (local runs), a `vendor/model` id gets the defaults below.
 */
export function getModelCapabilities(
  modelId: string,
  opts: ModelOptions = {}
): ModelCapabilities {
  const family = vendorModel(modelId, opts) ? 'vendor' : providerOf(modelId);
  const familyCaps = CAPABILITIES_BY_FAMILY[family] || {};
  const idCaps = CAPABILITIES_BY_ID[modelId] || {};

  return {
    supportsStructuredOutput: true, // safe default
    supportsToolCalling: true,
    supportsPromptCache: false,
    ...familyCaps,
    ...idCaps,
  };
}

/**
 * Guards against routing an incapable model to a structural critic role.
 * Throws a clear configuration error if the model cannot reliably produce structured output.
 * A `vendor/model` id (local runs) is unknown here, so the user must accept it.
 */
export function assertCanCritique(
  modelId: string,
  opts: ModelOptions = {}
): void {
  const vendor = vendorModel(modelId, opts);
  if (vendor && process.env[`${vendor.env}_CAN_CRITIQUE`]?.trim() !== '1') {
    throw new Error(
      `Configuration Error: "${modelId}" is not a model this toolbox knows, so it may not return the structured review a critic must give. If you accept that, set ${vendor.env}_CAN_CRITIQUE=1 in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env.`
    );
  }
  const caps = getModelCapabilities(modelId, opts);
  if (!caps.supportsStructuredOutput) {
    throw new Error(
      `Configuration Error: Model "${modelId}" cannot be used as a critic because it lacks reliable structured output support.`
    );
  }
}
