/**
 * Prompt touchpoints (plan E1e, §6.3 "prompts and skills"): markdown files at
 * fixed globs whose leading `---` block is YAML with a string `name`. Prompt
 * text inside code belongs to the call site and is not counted here.
 */
import path from 'node:path';

import { parse } from 'yaml';

import type { Touchpoint } from './inventory-schema';

export const PROMPT_GLOBS = [
  '.ai/skills/*.md',
  '.ai/*-skills/*.md',
  '.claude/skills/*/SKILL.md',
  '.claude/agents/*.md',
];

export type PromptTouchpoint = Pick<
  Touchpoint,
  'id' | 'file' | 'line' | 'callee' | 'class' | 'provider' | 'blast'
> & { blastSignals: Touchpoint['blastSignals'] };

export const isPromptPath = (file: string) =>
  PROMPT_GLOBS.some((g) => path.matchesGlob(file, g));

/** The YAML of the leading `---` block, or null when absent or invalid. */
function frontmatter(text: string): Record<string, unknown> | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!m) return null;
  try {
    const data: unknown = parse(m[1]);
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function detectPrompt({
  path: file,
  text,
}: {
  path: string;
  text: string;
}): PromptTouchpoint | null {
  if (!isPromptPath(file)) return null;
  const data = frontmatter(text);
  if (typeof data?.name !== 'string') return null;
  return {
    id: `${file}#prompt:${data.name}`,
    file,
    line: 1,
    callee: 'prompt',
    class: 'prompt',
    provider: {
      name: 'agent-host',
      locality: 'dynamic',
      candidates: [{ name: 'agent-host', locality: 'unknown' }],
      evidence: 'frontmatter without targets',
    },
    blast: 0,
    blastSignals: [],
  };
}
