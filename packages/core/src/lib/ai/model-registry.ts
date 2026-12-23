/**
 *
 * WHY THIS EXISTS
 * Today the repo picks the SDK by *role slot*, not by the model you asked for:
 *   - src/lib/ai/reflexion/providers-env.ts   → runnerFromEnv() always does
 *       google(creatorId) and anthropic(criticId)
 *   - src/lib/ai/reflexion/providers-user.ts  → runnerFromUser() always does
 *       google(creatorModel), critic pinned to anthropic(MODELS.CLAUDE)
 *   - src/app/api/chat/utils.ts               → initializeModel() picks the
 *       provider from user.preferredModel, then applies modelId *within* it.
 * That hard-couples a responsibility to a provider, which is exactly why you
 * cannot currently say "creator = claude-opus-4-6". This module inverts it:
 * given a concrete model id, infer the provider FROM THE ID and build the client.
 *
 * DESIGN RULES
 *  - Keep this module PURE and taxonomy-independent. It takes ONE already-resolved
 *    API key and returns a LanguageModel. Deciding *which* key to use — including
 *    the Jules-vs-Gemini nuance (both ride the Google SDK but use different key
 *    slots: user.julesApiKey vs user.geminiApiKey) — belongs in the resolver
 *    (src/lib/ai/model-resolver.ts), NOT here.
 *  - NO '@/' path alias in this file. It is imported by tsx CLI scripts where the
 *    alias does not resolve (same reason providers-env.ts avoids '@/').
 */
import { anthropic, createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI, google } from '@ai-sdk/google';
import { createOpenAI, openai } from '@ai-sdk/openai';
import type { LanguageModel, ToolSet } from 'ai';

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

/**
 * `userConfigOnly` is set by the web app: the model id alone decides the vendor,
 * and the call goes to that vendor's own address. Server settings that redirect
 * calls (LOCAL_MODEL_ENDPOINT, ANTHROPIC_BASE_URL, OPENAI_BASE_URL) apply to
 * local runs only.
 */

/**
 * Each vendor's own API address. Passed explicitly on the web path because the
 * Anthropic and OpenAI SDKs read ANTHROPIC_BASE_URL / OPENAI_BASE_URL from the
 * environment whenever no baseURL is given.
 */
export const VENDOR_URL = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
} as const;

export interface ModelOptions {
  userConfigOnly?: boolean;
  /** Local runs only: also accept a `vendor/model` id (see `vendorModel`). */
  anyVendor?: boolean;
}

export function providerOf(
  modelId: string,
  opts: ModelOptions = {}
): ProviderFamily {
  const id = (modelId ?? '').trim();
  if (
    !opts.userConfigOnly &&
    process.env.LOCAL_MODEL_ENDPOINT &&
    id === process.env.LOCAL_MODEL_NAME
  ) {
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

/** True for the model a local run sends to LOCAL_MODEL_ENDPOINT. */
export function isLocalModel(modelId: string): boolean {
  const name = process.env.LOCAL_MODEL_NAME;
  return !!process.env.LOCAL_MODEL_ENDPOINT && modelId.trim() === name;
}

/** Vendor names the toolbox already routes by the model id alone. */
const RESERVED_VENDOR = /^(anthropic|openai|google|gemini|jules|local)$/i;
/** Model family names (`claude/x`, `gpt/x`, `o3/x`): never a vendor of their own. */
const MODEL_FAMILY = /^(claude|gpt|chatgpt|o[1-9])$/i;

/**
 * Local runs only (`anyVendor`): the parts of a `vendor/model` id such as
 * `mistral/mistral-large-latest`, for a vendor that speaks the OpenAI API. Its
 * address and key are `<PROVIDER>_BASE_URL` and `<PROVIDER>_API_KEY`, read from
 * the local settings (lib/settings-files.ts).
 * Undefined for the web app, for the local model, for an id with no `/` and for
 * Google's `models/gemini-...` form. A valid vendor name wins over the known
 * prefixes: `omniroute/x` is the vendor `omniroute`, not an OpenAI id. Throws
 * for a reserved vendor name and for any other id with a `/`: it is never sent
 * to a known family because of its first letters.
 */
export function vendorModel(
  modelId: string,
  opts: ModelOptions
): { env: string; model: string } | undefined {
  if (!opts.anyVendor || opts.userConfigOnly) return undefined;
  const id = modelId.trim();
  if (isLocalModel(id) || !id.includes('/')) return undefined;
  const match = /^([a-z][a-z0-9-]*)\/([^/].*)$/i.exec(id);
  // Checked before the known prefixes: `gemini/x` would pass as a Google id.
  if (match && RESERVED_VENDOR.test(match[1])) {
    // The rest is offered only when it works alone: `gemini/2.5-pro` is not `2.5-pro`.
    const works = (() => {
      try {
        return !vendorModel(match[2], opts) && !!providerOf(match[2], opts);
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
 * Local runs only: the vendor a model comes from, for the rule that keeps the
 * planner and the critic apart. The family for the four known ones, and the
 * prefix for a `vendor/model` id, so `mistral/x` and `groq/y` are two vendors.
 */
export function vendorOf(modelId: string): string {
  const opts = { anyVendor: true };
  return (
    vendorModel(modelId, opts)?.env.toLowerCase() ?? providerOf(modelId, opts)
  );
}

export type ModelLocation = 'local' | 'cloud' | 'unknown';

/**
 * A model server's `name:tag` id, as Ollama and LM Studio write them:
 * `gpt-oss:120b`, `qwen3.5:4b`, `llama3.1:latest`. The tag must hold a letter,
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
 * this, `gpt-oss:120b` is read as an OpenAI cloud model because of its prefix.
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
  const provider = providerOf(modelId, opts);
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
        baseURL: opts.userConfigOnly
          ? VENDOR_URL.anthropic
          : anthropicBaseUrl(),
      })(modelId);
    case 'google':
      // The Google SDK reads no base-URL setting, so it always calls Google.
      return createGoogleGenerativeAI({ apiKey: key })(modelId);
    case 'openai':
      return createOpenAI({
        apiKey: key,
        baseURL: opts.userConfigOnly ? VENDOR_URL.openai : undefined,
      })(modelId);
  }
}

/**
 * The vendor-run web search tool for a model, under the tool name that vendor
 * expects, or null when the model has none (a local model). The vendor runs the
 * search and bills it to the same API key; this server fetches nothing.
 *
 * Lives here, not in the dashboard, because only this package depends on the
 * vendor SDKs.
 */
export function webSearchTools(modelId: string): ToolSet | null {
  switch (providerOf(modelId)) {
    case 'anthropic':
      // One search per reply: every search adds its full results to the input
      // (measured: 3 searches cost about 69,000 input tokens for one reply).
      return { web_search: anthropic.tools.webSearch_20250305({ maxUses: 1 }) };
    case 'google':
      return { google_search: google.tools.googleSearch({}) };
    case 'openai':
      return { web_search: openai.tools.webSearch({}) };
    case 'local':
      return null;
  }
}

/**
 * Optional catalog the UI can render as dropdown options and the resolver can
 * validate against. Keep this the single list of "models we know how to route".
 * Extend freely — the point of the whole exercise is Opus-vs-Flash granularity,
 * so list concrete ids, not just provider families.
 */
export type KeySlot = 'anthropic' | 'gemini' | 'openai' | 'jules';

export interface ModelCatalogEntry {
  id: string; // exact model id passed to the SDK
  label: string; // shown in the UI
  family: ProviderFamily;
  keySlot: KeySlot; // which user/env key to use
}

export const MODEL_CATALOG: ModelCatalogEntry[] = [
  // Anthropic. The 4.6 entries stay while saved Project/User settings use them.
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-opus-4-6',
    label: 'Claude Opus 4.6',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-sonnet-4-6',
    label: 'Claude Sonnet 4.6',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  {
    id: 'claude-haiku-4-5',
    label: 'Claude Haiku 4.5',
    family: 'anthropic',
    keySlot: 'anthropic',
  },
  // Google (Gemini)
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    family: 'google',
    keySlot: 'gemini',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (preview)',
    family: 'google',
    keySlot: 'gemini',
  },
  // Google (Jules — same SDK, different key slot). Needs an id distinct from the
  // Gemini entries because catalogEntry() resolves the key slot by id.
  {
    id: 'gemini-3.1-pro-preview-customtools',
    label: 'Google Jules (Gemini 3.1 Pro, custom tools)',
    family: 'google',
    keySlot: 'jules',
  },
  // OpenAI
  {
    id: 'gpt-6.1-sol',
    label: 'GPT-6.1 Sol',
    family: 'openai',
    keySlot: 'openai',
  },
];

export function catalogEntry(modelId: string): ModelCatalogEntry | undefined {
  return MODEL_CATALOG.find((m) => m.id === modelId);
}
