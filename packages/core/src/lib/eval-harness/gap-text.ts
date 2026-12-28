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
    'Add an eval script whose entry file names this prompt file and checks reference cases.',
    'M'
  ),
};

// The script reads code: it sees what is not there, not the harm. So each
// sentence below says what was looked for and what may happen.

const LR7_FAILURE: Record<string, string> = {
  'LR7-context-budget':
    'No token or byte limit on the input was found in the functions around the call or in a file that imports it, so a small local model may drop part of it.',
  'LR7-retry':
    'No check with a retry of the answer was found at the call, so one malformed answer from a small model may stop the run.',
  'LR7-schema-tools':
    'Tools and a structured output were found in one call, so a small model may break one of the two.',
};

/** For every code class. */
const UNGATED =
  'No pull request step that runs a test reaching this file was found, so a change may merge unchecked.';

const RUNG_FAILURE: Partial<Record<TouchpointClass, Record<string, string>>> = {
  'structured-output': {
    'CL-TYPE':
      'No schema check of the model output was found at the call, so output of another shape may reach the caller.',
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No check on what the output may trigger was found in code, so a wrong answer may cause an unwanted action.',
  },
  embedding: {
    'CL-TYPE':
      'No schema check of the vector was found at the call, so an error body or a vector of the wrong size may be stored.',
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No check on where the request goes or what is written was found in code, so a wrong target may get the data.',
  },
  'tool-use': {
    'CL-TYPE':
      'No schema check of the result was found at the call, so output of another shape may reach the code that acts on it.',
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No allowlist of tools was found in code, so the model may call every tool it is given.',
  },
  'agent-cli': {
    'CL-TYPE':
      "No schema check of the agent's output was found where the command runs, so output of another shape may reach the caller.",
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No limit on what the agent may do was found at the command, so it may act with the default permissions of its tool.',
  },
  'mcp-tool-surface': {
    'CL-TYPE':
      'No schema check of the tool arguments was found in the handlers listed, so a malformed call may reach their code.',
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No allowlist of tools was found in code, so any connected client may call every tool.',
  },
  'text-generation': {
    'CL-TYPE':
      'No schema check of the generated text was found where it is parsed, so text of another shape may reach the code that uses it.',
    'CL-GATE': UNGATED,
    'CL-CAPABILITY':
      'No check on what the text may trigger was found in code, so a wrong answer may cause an unwanted action.',
    'CL-EVAL':
      'No eval script that reaches this file was found, so a prompt or model change may make known answers worse unseen.',
    'CL-JUDGE':
      'No calibrated judge for this call was found, so a poor open-ended answer may go unnoticed.',
  },
  prompt: {
    'CL-TYPE':
      'No check script that names this prompt or its folder was found, so a prompt with malformed frontmatter may ship.',
    'CL-GATE':
      'No pull request step that runs a check of this prompt or its folder was found, so a change may merge unchecked.',
    'CL-CAPABILITY':
      'No declared limit on what the prompt may ask for was found, so it may ask for any action its host allows.',
    'CL-EVAL':
      'No eval script that names this prompt was found, so a change of wording may make its answers worse unseen.',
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
