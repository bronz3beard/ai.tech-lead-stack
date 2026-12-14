/**
 * Gates around touchpoints (plan E2c): CI workflows triggered by
 * `pull_request` and `.ai/hooks/*.json` hooks. Parsing is narrow (only the
 * keys the joins read); a file that does not parse is reported, not guessed.
 * Pure: callers pass the texts.
 */
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

export type Workflow =
  | { file: string; pullRequest: boolean; runs: string[] }
  | { file: string; error: string };
export type Hook =
  | { file: string; id: string; action: string; diffContains: string[] }
  | { file: string; error: string };

const workflowSchema = z.looseObject({
  on: z.union([
    z.string(),
    z.array(z.string()),
    z.record(z.string(), z.unknown()),
  ]),
  jobs: z
    .record(
      z.string(),
      z.looseObject({
        steps: z
          .array(z.looseObject({ run: z.string().optional() }))
          .optional(),
      })
    )
    .optional(),
});
const hookSchema = z.looseObject({
  id: z.string().min(1),
  action: z.string().min(1),
  condition: z
    .looseObject({ diffContains: z.array(z.string()).optional() })
    .optional(),
});

const message = (error: unknown) =>
  error instanceof z.ZodError ? z.prettifyError(error) : String(error);

export function parseWorkflow({
  file,
  text,
}: {
  file: string;
  text: string;
}): Workflow {
  try {
    const { on, jobs } = workflowSchema.parse(parseYaml(text));
    const triggers =
      typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on);
    const runs = Object.values(jobs ?? {}).flatMap((job) =>
      (job.steps ?? []).flatMap((s) => (s.run === undefined ? [] : [s.run]))
    );
    return { file, pullRequest: triggers.includes('pull_request'), runs };
  } catch (error) {
    return { file, error: message(error) };
  }
}

export function parseHook({
  file,
  text,
}: {
  file: string;
  text: string;
}): Hook {
  try {
    const { id, action, condition } = hookSchema.parse(JSON.parse(text));
    return { file, id, action, diffContains: condition?.diffContains ?? [] };
  } catch (error) {
    return { file, error: message(error) };
  }
}
