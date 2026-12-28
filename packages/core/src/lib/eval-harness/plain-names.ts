/**
 * Plain names for the codes in the report. `graph.json` and `show` use the
 * codes, so the report prints both.
 */
import type { TouchpointClass } from './inventory-schema';

/** Each kind of safety check: its name, then what it means. */
export const CHECKS: Readonly<Record<string, readonly [string, string]>> = {
  'CL-CAPABILITY': [
    'limit on what the AI may do',
    'Code allows only the tools, commands or files on a list.',
  ],
  'CL-TYPE': [
    'shape check',
    'Code checks that the answer, or the arguments, have the right shape.',
  ],
  'CL-TEST': [
    'test with a known right result',
    'A test runs this code and compares the result.',
  ],
  'CL-GATE': [
    'check on every pull request',
    'Something runs on every pull request and can stop it.',
  ],
  'CL-EVAL': [
    'eval with known cases',
    'Known cases are sent to the model and show whether the answers are still good.',
  ],
  'CL-JUDGE': [
    'scoring by a second model',
    'A second model scores the answers, and someone measured how often it agrees with a person.',
  ],
  'CL-HUMAN': ['approval by a person', 'A person looks at the answers.'],
  'LR7-context-budget': [
    'limit on the input',
    'For small models: an input that is too long is refused, not cut.',
  ],
  'LR7-retry': [
    'second try after a bad answer',
    'For small models: a bad answer is asked for once more.',
  ],
  'LR7-schema-tools': [
    'no tools together with a fixed shape',
    'For small models: one call never asks for both.',
  ],
};

export const CLASSES: Readonly<Record<TouchpointClass, string>> = {
  'structured-output': 'answer in a fixed shape',
  'text-generation': 'free text answer',
  'tool-use': 'model with tools',
  embedding: 'text turned into numbers',
  'agent-cli': 'agent command',
  'mcp-tool-surface': 'tools for an AI',
  prompt: 'prompt file',
};

/** The two questions about a judge, a model that scores answers. */
export const JUDGE_CHECKS = {
  P15: 'agreement with a person',
  P21: 'another model than the one it scores',
};

/** Where the model runs. */
export const LOCALITIES = {
  cloud: 'in the cloud',
  local: 'on this computer',
  dynamic: 'chosen at run time',
  unknown: 'not known',
};

/** The name alone, for tables: "What the names mean" has the codes. */
export const shortName = (id: string) => CHECKS[id]?.[0] ?? `\`${id}\``;

/** The name with its code beside it; a check of your own list has only a code. */
export const checkName = (id: string) =>
  CHECKS[id] ? `${CHECKS[id][0]} (\`${id}\`)` : `\`${id}\``;
