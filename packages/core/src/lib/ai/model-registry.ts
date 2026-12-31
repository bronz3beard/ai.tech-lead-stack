/**
 *
 * Given a concrete model id, infers the provider FROM THE ID and builds the
 * client, so any responsibility can run on any model.
 *
 * DESIGN RULES
 *  - Keep this module PURE and taxonomy-independent. It takes ONE already-resolved
 *    API key and returns a LanguageModel. Deciding *which* key to use, including
 *    the Jules-vs-Gemini nuance (both ride the Google SDK but use different key
 *    slots), belongs in the resolver (model-resolver.ts), NOT here.
 *  - NO '@/' path alias in this file. It is imported by tsx CLI scripts where the
 *    alias does not resolve.
 */
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

export type ProviderFamily = 'anthropic' | 'google' | 'openai' | 'local';

/**
 * Prefix rules, evaluated top-to-bottom. Add rows here when you onboard a new
 * model family. Jules models are Gemini variants → they resolve to 'google'
 * (the *key* used for them is chosen by the resolver, not by this table).
 */
const PREFIX_RULES: Array<[RegExp, ProviderFamily]> = [
  [/^claude/i, 'anthropic'],
  [/^(gemini|jules|models\/gemini)/i, 'google'],
  [/^(gpt|o[1-9]|chatgpt|text-|omni)/i, 'openai'],
];

export interface ModelOptions {
  /** Also accept a `vendor/model` id (see `vendorModel`). */
  anyVendor?: boolean;
}

export function providerOf(modelId: string): ProviderFamily {
  const id = (modelId ?? '').trim();
  if (process.env.LOCAL_MODEL_ENDPOINT && id === process.env.LOCAL_MODEL_NAME) {
    return 'local';
  }
  for (const [re, family] of PREFIX_RULES) {
    if (re.test(id)) return family;
  }
  throw new Error(
    `model-registry: cannot infer a provider for model id "${modelId}". ` +
      `Add a rule to PREFIX_RULES or pass an explicit family.`
  );
}

/** True for the model whose calls go to LOCAL_MODEL_ENDPOINT. */
export function isLocalModel(modelId: string): boolean {
  const name = process.env.LOCAL_MODEL_NAME;
  return !!process.env.LOCAL_MODEL_ENDPOINT && modelId.trim() === name;
}

/** Vendor names the toolbox already routes by the model id alone. */
const RESERVED_VENDOR = /^(anthropic|openai|google|gemini|jules|local)$/i;
/** Model family names (`claude/x`, `gpt/x`, `o3/x`): never a vendor of their own. */
const MODEL_FAMILY = /^(claude|gpt|chatgpt|o[1-9])$/i;

/**
 * With `anyVendor`: the parts of a `vendor/model` id such as
 * `mistral/mistral-large-latest`, for a vendor that speaks the OpenAI API. Its
 * address and key are `<PROVIDER>_BASE_URL` and `<PROVIDER>_API_KEY`, read from
 * the local settings (lib/settings-files.ts).
 * Undefined without the option, for the local model, for an id with no `/` and for
 * Google's `models/gemini-...` form. A valid vendor name wins over the known
 * prefixes: `omniroute/x` is the vendor `omniroute`, not an OpenAI id. Throws
 * for a reserved vendor name and for any other id with a `/`: it is never sent
 * to a known family because of its first letters.
 */
export function vendorModel(
  modelId: string,
  opts: ModelOptions
): { env: string; model: string } | undefined {
  if (!opts.anyVendor) return undefined;
  const id = modelId.trim();
  if (isLocalModel(id) || !id.includes('/')) return undefined;
  const match = /^([a-z][a-z0-9-]*)\/([^/].*)$/i.exec(id);
  // Checked before the known prefixes: `gemini/x` would pass as a Google id.
  if (match && RESERVED_VENDOR.test(match[1])) {
    // The rest is offered only when it works alone: `gemini/2.5-pro` is not `2.5-pro`.
    const works = (() => {
      try {
        return !vendorModel(match[2], opts) && !!providerOf(match[2]);
      } catch {
        return false;
      }
    })();
    throw new Error(
      `model-registry: the toolbox already knows the vendor in "${modelId}". ` +
        (works
          ? `Write the id without the "${match[1]}/" prefix: "${match[2]}".`
          : `Write the full model id with no vendor before it, for example claude-sonnet-5-5 or gemini-3.8-flash.`)
    );
  }
  if (match && MODEL_FAMILY.test(match[1])) {
    throw new Error(
      `model-registry: "${match[1]}" is a model family, not a vendor. Write the full model id, for example claude-sonnet-5-5 or o3-mini. For a model on your own computer, set LOCAL_MODEL_ENDPOINT and make LOCAL_MODEL_NAME equal to "${modelId}" exactly.`
    );
  }
  // `models` is not a vendor: `models/gemini-...` is how Google writes an id.
  if (match && match[1].toLowerCase() !== 'models') {
    return { env: match[1].toUpperCase().replace(/-/g, '_'), model: match[2] };
  }
  if (/^models\/gemini/i.test(id)) return undefined;
  throw new Error(
    `model-registry: "${modelId}" is not a model id this toolbox can use. Write it as vendor/model, for example mistral/mistral-large-latest. The vendor name starts with a letter and holds only letters, digits and "-".`
  );
}

/**
 * The vendor a model comes from, for the rule that keeps the
 * planner and the critic apart. The family for the four known ones, and the
 * prefix for a `vendor/model` id, so `mistral/x` and `groq/y` are two vendors.
 */
export function vendorOf(modelId: string): string {
  const opts = { anyVendor: true };
  return vendorModel(modelId, opts)?.env.toLowerCase() ?? providerOf(modelId);
}

export type ModelLocation = 'local' | 'cloud' | 'unknown';

/**
 * A model server's `name:tag` id, as Ollama and LM Studio write them:
 * `gpt-finetune:7b`, `qwen3.5:4b`, `llama3.1:latest`. The tag must hold a letter,
 * which keeps out hosted ids that end in a bare revision (`...-v2:0`).
 */
function isLocalTaggedId(id: string): boolean {
  // Checked in parts: one pattern for the whole id backtracks badly on a long
  // input, and an editor agent supplies this string.
  const [name, tag, ...rest] = id.split(':');
  return (
    rest.length === 0 &&
    tag !== undefined &&
    /^[a-z0-9][a-z0-9._-]*$/i.test(name) &&
    /^[a-z0-9._-]+$/i.test(tag) &&
    /[a-z]/i.test(tag)
  );
}

/**
 * Where a model runs, for analytics: on the user's machine or at a provider.
 *
 * This is deliberately looser than `providerOf`, which decides where a call is
 * SENT and so only trusts LOCAL_MODEL_ENDPOINT + LOCAL_MODEL_NAME. An editor
 * agent reports its own model name to the MCP server, and that server may have
 * no local settings at all, so the shape of the id is used as well. Without
 * this, `gpt-finetune:7b` is read as an OpenAI cloud model because of its prefix.
 */
export function modelLocation(
  modelId: string | null | undefined
): ModelLocation {
  const id = (modelId ?? '').trim();
  if (!id || id === 'unknown-model') return 'unknown';
  // Ollama serves some models from its own cloud under a `-cloud` tag.
  if (/[:-]cloud$/i.test(id)) return 'cloud';
  if (process.env.LOCAL_MODEL_NAME && id === process.env.LOCAL_MODEL_NAME) {
    return 'local';
  }
  if (isLocalTaggedId(id)) return 'local';
  return PREFIX_RULES.some(([re]) => re.test(id)) ? 'cloud' : 'unknown';
}

/**
 * The base URL to give the Anthropic SDK, or undefined to use its default.
 *
 * Anthropic's own clients (Claude Code included) read ANTHROPIC_BASE_URL
 * WITHOUT the version path and add `/v1` themselves; the AI SDK expects it WITH
 * `/v1`. A proxy configured the first way would get requests at
 * `<base>/messages` and answer 404, so both spellings are accepted here.
 */
export function anthropicBaseUrl(
  raw: string | undefined = process.env.ANTHROPIC_BASE_URL
): string | undefined {
  const base = raw?.trim().replace(/\/+$/, '');
  if (!base) return undefined;
  return /\/v\d+$/.test(base) ? base : `${base}/v1`;
}

/**
 * Build a LanguageModel for `modelId` using the supplied key. The SDK is chosen
 * purely from the model id, so any responsibility can be pointed at any model.
 */
export function createModel(
  modelId: string,
  apiKey: string,
  opts: ModelOptions = {}
): LanguageModel {
  const vendor = vendorModel(modelId, opts);
  if (vendor) {
    const baseURL = process.env[`${vendor.env}_BASE_URL`]?.trim();
    if (!baseURL || !apiKey?.trim()) {
      throw new Error(
        baseURL
          ? `model-registry: no API key supplied for model "${modelId}".`
          : `model-registry: no address for model "${modelId}". Set ${vendor.env}_BASE_URL in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env.`
      );
    }
    // Other vendors offer the chat completions API, not OpenAI's newer one.
    return createOpenAI({ baseURL, apiKey: apiKey.trim() }).chat(vendor.model);
  }
  const provider = providerOf(modelId);
  if (provider === 'local') {
    return createOpenAI({
      baseURL: process.env.LOCAL_MODEL_ENDPOINT,
      apiKey: apiKey || 'local',
    })(modelId);
  }
  if (!apiKey?.trim()) {
    throw new Error(
      `model-registry: no API key supplied for model "${modelId}".`
    );
  }
  const key = apiKey.trim();
  switch (provider) {
    case 'anthropic':
      return createAnthropic({
        apiKey: key,
        baseURL: anthropicBaseUrl(),
      })(modelId);
    case 'google':
      // The Google SDK reads no base-URL setting, so it always calls Google.
      return createGoogleGenerativeAI({ apiKey: key })(modelId);
    case 'openai':
      return createOpenAI({ apiKey: key })(modelId);
  }
}

/**
 * The models we know how to route: the single list, so keep it that way. It
 * gives a concrete id its key slot, its price and its place on a ladder.
 */
export type KeySlot = 'anthropic' | 'gemini' | 'openai' | 'jules';

export interface ModelCatalogEntry {
  id: string; // exact model id passed to the SDK
  family: ProviderFamily;
  keySlot: KeySlot; // which env key to use
}

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  // Anthropic. The 4.6 entries stay for setups whose settings still name them.
  {
    id: 'claude-opus-5-5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-sonnet-5-5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-opus-4-6',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-sonnet-4-6',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-haiku-4-5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  // Google (Gemini)
  {
    id: 'gemini-3.8-flash',
    family: 'google',
    keySlot: 'gemini',
  },
  {
    id: 'gemini-3.1-pro-preview',
    family: 'google',
    keySlot: 'gemini',
  },
  // Google (Jules — same SDK, different key slot). Needs an id distinct from the
  // Gemini entries because catalogEntry() resolves the key slot by id.
  {
    id: 'gemini-3.1-pro-preview-customtools',
    family: 'google',
    keySlot: 'jules',
  },
  // OpenAI
  {
    id: 'gpt-6.1-sol',
    family: 'openai',
    keySlot: 'openai',
  },
];

export function catalogEntry(modelId: string): ModelCatalogEntry | undefined {
  return MODEL_CATALOG.find((m) => m.id === modelId);
}
