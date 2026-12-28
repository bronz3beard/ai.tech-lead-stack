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

/** By `<class> <requirement>`. */
const RECIPES: Readonly<Record<string, (place: Place) => Solution>> = {
  'mcp-tool-surface CL-TYPE': ({ file, line }) => ({
    need: 'harness',
    title: 'Check the tool arguments with a schema',
    files: [{ path: `${file}:${line}`, code: TOOL_ARGUMENTS }],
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
