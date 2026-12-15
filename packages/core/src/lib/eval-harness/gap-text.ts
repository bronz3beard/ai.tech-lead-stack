/**
 * The fixed gap text (plan §6.4, E2fb): what an unmet requirement lets go
 * wrong for a touchpoint class, the cheapest control that closes it, and its
 * effort, worded for any stack (no library or CI vendor names). A full-mode
 * pass may reword `failureMode` for the top 5 gaps, never remove it. Every (class, requirement) pair `requiredFor` can produce has
 * text; a missing pair throws, so a script-only report is never incomplete.
 */
import type { TouchpointClass } from './inventory-schema';

export interface GapText {
  failureMode: string;
  cheapestControl: string;
  effort: 'S' | 'M' | 'L';
}

type Fix = Omit<GapText, 'failureMode'>;
const fix = (cheapestControl: string, effort: Fix['effort']): Fix => ({
  cheapestControl,
  effort,
});

const CODE_FIX: Record<string, Fix> = {
  'CL-TYPE': fix(
    'Validate the result against a runtime schema before it is used.',
    'S'
  ),
  'CL-GATE': fix(
    'Run the test that reaches this file in CI on every pull request, or add a .ai/hooks rule for its path.',
    'S'
  ),
  'CL-CAPABILITY': fix(
    'Check an allowlist of tools, commands or paths in code before acting.',
    'M'
  ),
  'CL-EVAL': fix(
    'Add an eval script whose entry file imports this file and checks reference cases.',
    'M'
  ),
  'CL-JUDGE': fix(
    'Pin the judge model id in code and calibrate it with labelled rows in .ai/judge-calibration.json.',
    'L'
  ),
  'LR7-context-budget': fix(
    "Bound the input with a token or byte budget, or set the local model's context size.",
    'S'
  ),
  'LR7-retry': fix('Validate the output and retry once when it fails.', 'S'),
  'LR7-schema-tools': fix(
    'Split the call: tools in one call, the structured output in a second.',
    'M'
  ),
};

const PROMPT_FIX: Record<string, Fix> = {
  'CL-TYPE': fix(
    "Validate the prompt's frontmatter in a validate, lint or check script that names its folder.",
    'S'
  ),
  'CL-GATE': fix(
    "Run the folder's validate, lint or check script in CI on every pull request.",
    'S'
  ),
  'CL-EVAL': fix(
    "Add an eval script whose entry file names this prompt's folder and checks reference cases.",
    'M'
  ),
  'LR7-context-budget': fix(
    'Feed the model byte-capped script output, not whole files, and say so in the prompt.',
    'S'
  ),
};

const LR7_FAILURE: Record<string, string> = {
  'LR7-context-budget':
    "An input longer than a small model's context is cut silently, so the answer rests on part of it.",
  'LR7-retry':
    'One malformed structured answer from a small model fails the run instead of being retried once.',
  'LR7-schema-tools':
    'Tools and a structured output in one call: small models often break one of the two.',
};

const unchecked = (what: string) =>
  `A change to ${what} merges without any check running on the pull request.`;

const RUNG_FAILURE: Partial<Record<TouchpointClass, Record<string, string>>> = {
  'structured-output': {
    'CL-TYPE':
      'Model output that does not match the expected shape reaches the caller unvalidated.',
    'CL-GATE': unchecked('the output contract'),
    'CL-CAPABILITY':
      'Nothing limits what the parsed output may trigger downstream.',
  },
  embedding: {
    'CL-TYPE':
      'A vector of the wrong size, or an error body, is stored or compared as if valid.',
    'CL-GATE': unchecked('the embedding call'),
    'CL-CAPABILITY':
      'Nothing limits where the request is sent or what is written with its result.',
  },
  'tool-use': {
    'CL-TYPE':
      'Tool arguments the model produced reach the handlers without a checked shape.',
    'CL-GATE': unchecked('the tools or their handlers'),
    'CL-CAPABILITY':
      'The model can call every tool it is given; no allowlist is checked in code.',
  },
  'agent-cli': {
    'CL-TYPE': "The agent's output is used without checking its shape.",
    'CL-GATE': unchecked('the agent command'),
    'CL-CAPABILITY':
      'The spawned agent runs with whatever permissions its CLI defaults to.',
  },
  'mcp-tool-surface': {
    'CL-TYPE':
      'Tool call arguments from a client reach the handlers without a checked shape.',
    'CL-GATE': unchecked('the tool handlers'),
    'CL-CAPABILITY':
      'Any connected client can call every tool; no capability boundary is checked in code.',
  },
  'text-generation': {
    'CL-TYPE':
      'Generated text is used as data (parsed, stored, run) without a checked shape.',
    'CL-GATE': unchecked('the prompt or the call'),
    'CL-CAPABILITY':
      'Nothing limits what the generated text may trigger downstream.',
    'CL-EVAL':
      'A prompt or model change degrades answers on known inputs; no reference cases catch it.',
    'CL-JUDGE':
      'Open-ended answers outside the reference cases are never scored.',
  },
  prompt: {
    'CL-TYPE':
      'Malformed frontmatter or a missing input contract ships without a validator noticing.',
    'CL-GATE':
      'A change to the prompt merges without its validator running on the pull request.',
    'CL-CAPABILITY':
      'The prompt may ask for any action its host allows; no boundary is declared and checked.',
    'CL-EVAL':
      "A wording change degrades the prompt's behaviour; no reference cases catch it.",
  },
};

export function gapText({
  cls,
  requirement,
}: {
  cls: TouchpointClass;
  requirement: string;
}): GapText {
  const failureMode =
    RUNG_FAILURE[cls]?.[requirement] ?? LR7_FAILURE[requirement];
  const fixFor =
    (cls === 'prompt' ? PROMPT_FIX[requirement] : undefined) ??
    CODE_FIX[requirement];
  if (failureMode === undefined || fixFor === undefined)
    throw new Error(`no gap text for ${cls} ${requirement}`);
  return { failureMode, ...fixFor };
}
