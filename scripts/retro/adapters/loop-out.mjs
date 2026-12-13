import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Reflexion-loop run folder (`.loop-out/<run>/`) → digest fields.
 * Pointer-only (retro report §5.8): ids, statuses and enums, never free text.
 */
export async function loopOut(runPath) {
  const state = JSON.parse(await readFile(path.join(runPath, 'state.json'), 'utf8'));
  const isolation = state.activeIsolationLevel ?? state.isolation;
  return {
    runId: matches(state.runId, /^[\w.-]{1,80}$/) ? state.runId : path.basename(runPath),
    status: matches(state.status, /^[A-Z][A-Z_]{1,30}$/) ? state.status : null,
    separation: { isolation: matches(isolation, /^L[0-3]$/) ? isolation : null, criticAdvisory: hasAdvisory(state.criticAdvisory) },
  };
}

// Only enum-shaped values pass; an advisory (`true` or its "STRONG — …" text) becomes a boolean: no free text leaks.
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const hasAdvisory = (value) => value === true || (typeof value === 'string' && value.trim() !== '');
