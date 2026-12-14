/**
 * Prompt touchpoints (plan E1e, §6.3 "prompts and skills"): markdown files at
 * fixed globs whose leading `---` block is YAML with a string `name`. Prompt
 * text inside code belongs to the call site and is not counted here.
 */
import path from 'node:path';

export const PROMPT_GLOBS = [
  '.ai/skills/*.md',
  '.ai/*-skills/*.md',
  '.claude/skills/*/SKILL.md',
  '.claude/agents/*.md',
];

export const isPromptPath = (file: string) =>
  PROMPT_GLOBS.some((g) => path.matchesGlob(file, g));
