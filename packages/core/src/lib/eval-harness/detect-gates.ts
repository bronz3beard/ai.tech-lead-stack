/**
 * Gates around touchpoints (plan E2c): CI workflows triggered by
 * `pull_request` and `.ai/hooks/*.json` hooks. Parsing is narrow (only the
 * keys the joins read); a file that does not parse is reported, not guessed.
 * Pure: callers pass the texts.
 */
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { CHECK_KEY, type Control, scriptText } from './detect-controls';
import type { Touchpoint } from './inventory-schema';
import { aliasCalls, expandAlias, type Manifest } from './package-scripts';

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

const HUMAN_ACTION = 'require-human-approve';

/** One control per hook with `diffContains` globs: `CL-HUMAN` when it asks a
 * human to approve, else `CL-GATE`; attached to touchpoints whose file matches
 * a glob. Hooks without globs are not path joins; unreadable hooks are
 * reported by the caller. */
export function hookControls({
  touchpoints,
  hooks,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file'>[];
  hooks: readonly Hook[];
}): Control[] {
  return hooks
    .flatMap((h) => ('error' in h || h.diffContains.length === 0 ? [] : [h]))
    .map((h) => {
      const rung = h.action === HUMAN_ACTION ? 'CL-HUMAN' : 'CL-GATE';
      const hit = touchpoints.filter((t) =>
        h.diffContains.some((glob) => path.matchesGlob(t.file, glob))
      );
      return {
        id: `${rung}:${h.file}`,
        rung,
        file: h.file,
        evidence: `hook "${h.id}" (${h.action}) on ${h.diffContains.join(', ')}`,
        attachedTo: hit.map((t) => t.id).sort(),
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export const RUNNERS = [
  'jest',
  'vitest',
  'node --test',
  'playwright test',
  'pnpm -r test',
  'npm test',
  'pnpm test',
];
/** The first test runner `text` runs, matched as a whole command word. */
export const runnerIn = (text: string) =>
  RUNNERS.find((r) =>
    new RegExp(`(^|[\\s;&|'"])${r}($|[\\s;&|'"])`).test(text)
  );

/** The folder of the nearest `package.json` above `file`. */
const packageOf = (manifests: readonly Manifest[], file: string) =>
  manifests
    .map((m) => m.dir)
    .filter((d) => d === '' || file.startsWith(`${d}/`))
    .sort((a, b) => b.length - a.length)[0] ?? '';

/** One `CL-GATE` per workflow. A tested touchpoint (one with `CL-TEST`) is
 * attached when a `pull_request` step runs a test runner, after one level of
 * script aliases from the root and the touchpoint's own package. A prompt is
 * attached when a `pull_request` step runs a `validate*`, `lint*` or
 * `check*` script whose text names the prompt's folder (as `CL-TYPE`), read
 * from the package the step's `--filter` selects, else from the root. */
export function ciGateControls({
  touchpoints,
  workflows,
  manifests,
  tested,
  shellTexts,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  tested: ReadonlySet<string>;
  shellTexts: ReadonlyMap<string, string>;
}): Control[] {
  const code = touchpoints.filter((t) => tested.has(t.id));
  const prompts = touchpoints.filter((t) => t.class === 'prompt');
  /** The manifest a step runs in: the one `--filter` selects (by name or
   * folder), else the root. */
  const selected = (filter: string | null) =>
    manifests.find((m) =>
      filter === null
        ? m.dir === ''
        : m.name === filter || m.dir === path.posix.normalize(filter)
    );
  /** Prompts whose folder the selected package's check script names. */
  const checked = ({
    name,
    filter,
  }: {
    name: string;
    filter: string | null;
  }) => {
    const m = selected(filter);
    const own = m?.scripts[name];
    if (!m || own === undefined || !CHECK_KEY.test(name)) return [];
    const text = scriptText({ manifests, dir: m.dir, text: own, shellTexts });
    return prompts.filter((p) => text.includes(path.posix.dirname(p.file)));
  };
  return workflows
    .flatMap((wf) => {
      if ('error' in wf) return [];
      const runners = new Set<string>();
      const hit = new Set<string>();
      for (const run of wf.pullRequest ? wf.runs : []) {
        const dirs = new Set([
          '',
          ...code.map((t) => packageOf(manifests, t.file)),
        ]);
        for (const call of aliasCalls(run)) {
          const named = checked(call);
          if (named.length > 0) runners.add(`"${call.name}"`);
          for (const p of named) hit.add(p.id);
        }
        for (const dir of dirs) {
          const runner = runnerIn(expandAlias({ manifests, dir, text: run }));
          if (!runner) continue;
          runners.add(runner);
          for (const t of code)
            if (packageOf(manifests, t.file) === dir) hit.add(t.id);
        }
      }
      const evidence = !wf.pullRequest
        ? 'not triggered by pull_request'
        : `pull_request runs ${[...runners].sort().join(', ') || 'no test runner'}`;
      return [
        {
          id: `CL-GATE:${wf.file}`,
          rung: 'CL-GATE',
          file: wf.file,
          evidence,
          attachedTo: [...hit].sort(),
        },
      ];
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
