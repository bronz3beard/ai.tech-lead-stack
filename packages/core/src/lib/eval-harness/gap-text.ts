/**
 * The fixed gap text (plan §6.4, E2fb): what an unmet requirement lets go
 * wrong for a touchpoint class, the cheapest control that closes it (the title
 * of its solution), and its effort, worded for any stack (no library or CI
 * vendor names). No model changes it: a full-mode pass only adds a verdict.
 * Every (class, requirement) pair `requiredFor` can produce has text; a missing
 * pair throws, so a report is never incomplete.
 */
import type { TouchpointClass } from './inventory-schema';
import { recipeFor } from './solutions';

export interface GapText {
  failureMode: string;
  cheapestControl: string;
  effort: 'S' | 'M' | 'L';
}

const EFFORT: Readonly<Record<string, GapText['effort']>> = {
  'CL-TYPE': 'S',
  'CL-GATE': 'S',
  'CL-CAPABILITY': 'M',
  'CL-EVAL': 'M',
  'CL-JUDGE': 'L',
  'LR7-context-budget': 'S',
  'LR7-retry': 'S',
  'LR7-schema-tools': 'M',
};

/** The seed ladder only proposes this rung, so it has no recipe yet. A ladder of
 * your own can ask for it. */
export const NO_RECIPE = 'CL-CAPABILITY';
const CAPABILITY_FIX =
  'Check an allowlist of tools, commands or paths in code before acting.';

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
      'No check that fails when a field is missing was found for the model output, so output of another shape may reach the caller.',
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
      'No check that fails when a field is missing was found where the generated text is parsed, so text of another shape may reach the code that uses it.',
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
  const effort = EFFORT[requirement];
  if (failureMode === undefined || effort === undefined)
    throw new Error(`no gap text for ${cls} ${requirement}`);
  const cheapestControl =
    requirement === NO_RECIPE
      ? CAPABILITY_FIX
      : recipeFor({ cls, requirement }).title;
  return { failureMode, cheapestControl, effort };
}
