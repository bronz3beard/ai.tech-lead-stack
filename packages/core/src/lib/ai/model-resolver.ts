/**
 *
 * Decides WHICH model plays each responsibility and builds the client for it,
 * on top of the provider-agnostic factory in ./model-registry.
 *
 * Responsibilities (ratified): planner | implementer | auditor | adjudicator.
 *   - planner      → produces the plan/blueprint          (reflexion "creator")
 *   - implementer  → writes the code in the sandbox       (orchestrator/MCP write path)
 *   - auditor      → reviews / critiques, must differ     (reflexion "critic")
 *   - adjudicator  → final verdict in the reflexion loop
 *
 * Precedence (highest wins):
 *   1. Env settings, one list per role (ENV_BY_ROLE)
 *   2. System default (MODELS.*)
 *
 * API keys come from the environment too (KEY_SETTING).
 *
 * tsx-SAFE: this module is imported by runnerFromEnv(), which runs under tsx in
 * scripts/reflexion-loop.ts. Therefore NO '@/' path alias.
 */
import type { LanguageModel } from 'ai';

import { MODELS } from './constants';
import {
  catalogEntry,
  createModel,
  providerOf,
  vendorModel,
  type ModelOptions,
} from './model-registry';

export type Responsibility =
  'planner' | 'implementer' | 'auditor' | 'adjudicator';
export type KeySlot = 'anthropic' | 'gemini' | 'openai' | 'jules';
/** Where a `vendor/model` id's key comes from: `<PROVIDER>_API_KEY` in `.env`. */
export type VendorSlot = `vendor:${string}`;

/** Adapter mapping legacy Reflexion vocabulary to the unified Responsibility taxonomy */
export function toResponsibility(
  role: 'creator' | 'critic' | 'adjudicator'
): Responsibility {
  if (role === 'creator') return 'planner';
  if (role === 'critic') return 'auditor';
  return role;
}

/** Env vars checked per role, in order. Legacy names kept for back-compat. */
const ENV_BY_ROLE: Record<Responsibility, string[]> = {
  planner: [
    'MODEL_PLANNER',
    'REFLEXION_CREATOR_MODEL',
    'REQUIREMENTS_DEVELOPMENT_MODEL',
  ],
  implementer: ['MODEL_IMPLEMENTER'],
  auditor: ['MODEL_AUDITOR', 'REFLEXION_CRITIC_MODEL', 'CODE_AUDIT_MODEL'],
  adjudicator: ['MODEL_ADJUDICATOR', 'REFLEXION_ADJUDICATOR_MODEL'],
};

/** The env variable that chooses a role's model: the one set, else the first one read. */
export function envSettingFor(role: Responsibility): string {
  const names = ENV_BY_ROLE[role];
  return names.find((key) => process.env[key]?.trim()) ?? names[0];
}

/**
 * What a role's model becomes on a local run as its env settings are removed
 * one by one, the one in force first: each older setting that is set, in the
 * order they take over, and last the system default (no `setting`).
 */
export function afterRemovingSettings(
  role: Responsibility
): { id: string; setting?: string }[] {
  const [, ...older] = ENV_BY_ROLE[role].filter((k) => process.env[k]?.trim());
  return [
    ...older.map((setting) => ({
      id: normalizeLegacy(process.env[setting]!.trim()),
      setting,
    })),
    { id: SYSTEM_DEFAULT[role] },
  ];
}

/**
 * System defaults. NOTE: `auditor` defaults to Claude — this unifies the reflexion
 * critic (was MODELS.CLAUDE) and the orchestrator auditor (was legacy 'jules').
 * If you want the old orchestrator behaviour, set CODE_AUDIT_MODEL=jules.
 */
const SYSTEM_DEFAULT: Record<Responsibility, string> = {
  planner: MODELS.GEMINI,
  implementer: MODELS.GEMINI,
  auditor: MODELS.CLAUDE,
  adjudicator: MODELS.CLAUDE,
};

/** Map a legacy symbolic family to a concrete id; pass concrete ids through. */
export function normalizeLegacy(value: string): string {
  switch (value) {
    case 'gemini':
      return MODELS.GEMINI;
    case 'claude':
      return MODELS.CLAUDE;
    case 'openai':
      return MODELS.OPENAI;
    case 'jules':
      return MODELS.JULES;
    default:
      return value; // already a concrete id
  }
}

export type ModelSource = 'env' | 'default';

export interface ResolvedModel {
  id: string;
  source: ModelSource;
}

/** Resolve the model id and reporting source layer for a responsibility. */
export function resolveModelWithSource(role: Responsibility): ResolvedModel {
  for (const key of ENV_BY_ROLE[role]) {
    const v = process.env[key]?.trim();
    if (v) return { id: normalizeLegacy(v), source: 'env' };
  }
  return { id: SYSTEM_DEFAULT[role], source: 'default' };
}

/** The env setting that holds each slot's API key on a local run, by name. */
export const KEY_SETTING: Record<KeySlot, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  jules: 'JULES_API_KEY',
};

const KEY_LABEL: Record<KeySlot, string> = {
  anthropic: 'Claude',
  gemini: 'Gemini',
  openai: 'OpenAI',
  jules: 'Jules',
};

export function isVendorSlot(slot: KeySlot | VendorSlot): slot is VendorSlot {
  return slot.startsWith('vendor:');
}

/** Resolve the API key for a given key slot from the environment. */
export function keyFor(slot: KeySlot | VendorSlot): string {
  const vendor = isVendorSlot(slot);
  const setting = vendor
    ? `${slot.slice('vendor:'.length)}_API_KEY`
    : KEY_SETTING[slot];
  const key =
    process.env[setting]?.trim() ||
    (slot === 'gemini' && process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim());
  if (key) return key;
  const what = vendor
    ? "No API key for this model's vendor."
    : `No ${KEY_LABEL[slot]} API key.`;
  throw new Error(
    `${what} Set ${setting} in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env.`
  );
}

/** Pick the key slot for a model id: catalog first, else infer from provider family. */
export function slotForModel(id: string): KeySlot;
export function slotForModel(
  id: string,
  opts: ModelOptions
): KeySlot | VendorSlot;
export function slotForModel(
  id: string,
  opts: ModelOptions = {}
): KeySlot | VendorSlot {
  const entry = catalogEntry(id);
  if (entry) return entry.keySlot;
  const vendor = vendorModel(id, opts);
  if (vendor) return `vendor:${vendor.env}`;
  const family = providerOf(id); // throws on unknown ids — surfaces bad config early
  return family === 'anthropic'
    ? 'anthropic'
    : family === 'openai'
      ? 'openai'
      : 'gemini';
}

/**
 * Resolve a responsibility to both its concrete id and a ready LanguageModel.
 * The id is returned alongside the model because buildRunner needs it for the
 * PRICE_PER_MTOK cost lookup.
 */
export function buildRoleModel(
  role: Responsibility,
  opts: ModelOptions = {}
): { id: string; model: LanguageModel } {
  const { id } = resolveModelWithSource(role);
  const model = createModel(id, keyFor(slotForModel(id, opts)), opts);
  return { id, model };
}

/** Guard: two responsibilities must use different models (e.g. writer vs grader). */
export function assertDistinctModels(
  a: string,
  b: string,
  labelA = 'planner',
  labelB = 'auditor'
): void {
  if (a === b) {
    throw new Error(
      `The ${labelA} model (${a}) and the ${labelB} model (${b}) must be distinct so the writer never grades its own work.`
    );
  }
}
