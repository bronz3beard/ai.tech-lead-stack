import type { Touchpoint } from '../../inventory-schema';

/** A cloud text-generation touchpoint in `src/chat.ts`, blast 2. */
export const touchpoint = (over: Partial<Touchpoint> = {}): Touchpoint => ({
  id: 'src/chat.ts#generateText:1',
  file: 'src/chat.ts',
  line: 1,
  callee: 'generateText',
  class: 'text-generation',
  provider: { name: 'anthropic', locality: 'cloud', evidence: 'x' },
  modelId: 'claude-opus-5-5',
  usesTools: false,
  usesSchema: false,
  hasOutputCap: false,
  hasRetry: false,
  hasContextBudget: false,
  safeguardEvidence: [],
  role: 'subject',
  blast: 2,
  blastSignals: [],
  ...over,
});

const rung = (id: string, order: number, deterministic = true) => ({
  id,
  order,
  status: 'active' as const,
  deterministic,
});

/** The v1 ladder's ids, order and determinism; CL-CAPABILITY proposed. */
export const ladderV1 = {
  reviewedAt: '2026-12-12',
  rungs: [
    { ...rung('CL-CAPABILITY', 5), status: 'proposed' as const },
    rung('CL-TYPE', 10),
    rung('CL-TEST', 20),
    rung('CL-GATE', 30),
    rung('CL-EVAL', 40),
    rung('CL-JUDGE', 50, false),
    rung('CL-HUMAN', 60, false),
  ],
};

/** The schemas that samples of code check with. */
export const SCHEMAS =
  "\nimport { z } from 'zod'; const S = z.object({ id: z.string() }); const Schema = S;";
