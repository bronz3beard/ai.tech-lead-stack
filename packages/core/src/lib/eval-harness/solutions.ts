/**
 * What to build for a missing check: the files, their code, and when it is
 * done. `solutions.test.ts` puts each recipe into a small repository and scans
 * it, so a recipe that does not close its own gap fails there.
 */
import type { Touchpoint } from './inventory-schema';
import { isParsed } from './required-controls';

export interface Solution {
  need: 'eval' | 'harness';
  title: string;
  /** A `path` that ends in `:<line>` is an existing file: its code says where
   * it goes. */
  files: { path: string; code: string }[];
  doneWhen: string;
}
type Place = Pick<Touchpoint, 'class' | 'file' | 'line'>;

const TOOL_ARGUMENTS = `// First lines of every handler that gets tool arguments. "path" is an example:
// each tool has its own schema. Needs: import { z } from 'zod';
const args = z.object({ path: z.string().min(1) }).safeParse(request.params.arguments);
if (!args.success)
  return { isError: true, content: [{ type: 'text', text: args.error.message }] };
// From here on, read args.data only.`;

const ANSWER = `// After the call, in the same function; "text" is the answer it returned.
// Name every field you use: "status" is an example. Needs: import { z } from 'zod';
const Answer = z.object({ status: z.enum(['ok', 'failed']) });
const answer = Answer.parse(JSON.parse(text));`;

const TOOL_CALL = `// After the call, in the same function; "result" is what it returned.
// "path" is an example: each tool has its own schema. Needs: import { z } from 'zod';
const Arguments = z.object({ path: z.string().min(1) });
const toolCall = result.toolCalls[0]; // or where your SDK puts the tool call
const args = toolCall ? Arguments.parse(toolCall.input) : null;`;

const VECTOR = `// After the call, in the same function; "embedding" is the vector it returned.
// 1536 is an example: use the size your model gives. Needs: import { z } from 'zod';
const Vector = z.array(z.number()).length(1536);
const vector = Vector.parse(embedding);`;

const AGENT_OUTPUT = `// After the command, in the same function; "run" is what spawnSync returned.
// The prompt has to ask for this JSON and nothing else. "status" is an example.
// Needs: import { z } from 'zod';
if (run.status !== 0) throw new Error(\`The agent failed: \${run.stderr}\`);
const Answer = z.object({ status: z.enum(['ok', 'failed']) });
const answer = Answer.parse(JSON.parse(run.stdout.toString()));`;

/** A recipe that is one piece of code for the place itself. */
const atPlace =
  (recipe: { title: string; code: string; doneWhen: string }) =>
  ({ file, line }: Place): Solution => ({
    need: 'harness',
    title: recipe.title,
    files: [{ path: `${file}:${line}`, code: recipe.code }],
    doneWhen: recipe.doneWhen,
  });

const checkAnswer = atPlace({
  title: 'Check the answer with a schema before using it',
  code: ANSWER,
  doneWhen: 'An answer of the wrong shape throws before anything uses it.',
});

/** By `<class> <requirement>`. */
const RECIPES: Readonly<Record<string, (place: Place) => Solution>> = {
  'text-generation CL-TYPE': checkAnswer,
  'structured-output CL-TYPE': checkAnswer,
  'tool-use CL-TYPE': atPlace({
    title: 'Check what the model asks a tool to do with a schema',
    code: TOOL_CALL,
    doneWhen:
      'A tool call with a wrong argument throws before your code uses it.',
  }),
  'embedding CL-TYPE': atPlace({
    title: 'Check the size of the vector before using it',
    code: VECTOR,
    doneWhen:
      'A vector of another size throws before it is stored or compared.',
  }),
  'agent-cli CL-TYPE': atPlace({
    title: 'Check what the agent command printed',
    code: AGENT_OUTPUT,
    doneWhen:
      'Output that is not the expected JSON throws before anything uses it.',
  }),
  'mcp-tool-surface CL-TYPE': atPlace({
    title: 'Check the tool arguments with a schema',
    code: TOOL_ARGUMENTS,
    doneWhen: 'A call with a wrong type returns isError and does nothing.',
  }),
};

/** What to build at `place` for `requirement`. Throws when there is no recipe,
 * so a new requirement cannot ship without one. */
export function solutionFor({
  place,
  requirement,
}: {
  place: Place;
  requirement: string;
}): Solution {
  const recipe = RECIPES[`${place.class} ${requirement}`];
  if (!recipe) throw new Error(`no solution for ${place.class} ${requirement}`);
  const solution = recipe(place);
  if (place.class === 'prompt' || isParsed(place.file)) return solution;
  const path = `${place.file}:${place.line}`;
  return {
    ...solution,
    files: [{ path, code: 'There is no code for this language yet.' }],
  };
}
