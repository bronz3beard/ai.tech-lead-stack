/**
 * Gates around touchpoints (plan E2c): CI workflows triggered by
 * `pull_request` and `.ai/hooks/*.json` hooks. Parsing is narrow (only the
 * keys the joins read); a file that does not parse is reported, not guessed.
 * Pure: callers pass the texts.
 */
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import type ts from 'typescript';

import { oncePer } from './ast';
import { CHECK_KEY, type Control, manifestFile } from './detect-controls';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import {
  type AliasCall,
  aliasCalls,
  aliasNames,
  codeFiles,
  isPlaceUnknown,
  type Manifest,
  packageOf,
  packagesRun,
  programWords,
  scriptParts,
  wordsOf,
} from './package-scripts';
import { namedIn, namesIn } from './prompt-names';
import { pythonStep } from './python-ci';

export type Workflow =
  | {
      file: string;
      pullRequest: boolean;
      runs: string[];
      /** The same steps for Python: where each runs, and whether every pull
       * request runs it and fails with it. */
      steps: { run: string; dir: string; sure: boolean }[];
      /** What a pull request may run that is not read: actions outside the
       * known ones, reusable workflows, another shell or trigger. */
      unread: string[];
    }
  | { file: string; error: string };
export type Hook =
  | { file: string; id: string; action: string; diffContains: string[] }
  | { file: string; error: string };

const defaultsSchema = z
  .looseObject({
    run: z
      .looseObject({
        shell: z.string().optional(),
        'working-directory': z.string().optional(),
      })
      .optional(),
  })
  .optional();
const workflowSchema = z.looseObject({
  defaults: defaultsSchema,
  on: z.union([
    z.string(),
    z.array(z.string()),
    z.record(z.string(), z.unknown()),
  ]),
  jobs: z
    .record(
      z.string(),
      z.looseObject({
        uses: z.string().optional(),
        if: z.unknown().optional(),
        'runs-on': z.unknown().optional(),
        needs: z.union([z.string(), z.array(z.string())]).nullish(),
        'continue-on-error': z.unknown().optional(),
        defaults: defaultsSchema,
        steps: z
          .array(
            z.looseObject({
              run: z.string().optional(),
              uses: z.string().optional(),
              shell: z.string().optional(),
              if: z.unknown().optional(),
              'continue-on-error': z.unknown().optional(),
              'working-directory': z.string().optional(),
            })
          )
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

/** Actions that set up a job, upload files or scan code: they run no tests. */
const KNOWN_ACTIONS =
  /^(?:actions\/(?:checkout|cache|setup-[\w-]+|(?:upload|download)-artifact)|github\/codeql-action\/[\w-]+|astral-sh\/(?:setup-uv|ruff-action)|snok\/install-poetry|pnpm\/action-setup|codecov\/codecov-action)(?:\/[\w-]+)?@/;
/** They stop at the first failure; `bash {0}` does not. */
const SHELLS = /^(?:bash|sh)(?:$| (?:.{0,99} )?-\w{0,9}e)/;
/** Triggers that also check a pull request. */
const OTHER_TRIGGERS = ['pull_request_target', 'merge_group'];

/** A package script that may test or check something. */
const MAY_CHECK = /test|^(?:validate|lint|check)/;

/** Runs on every pull request, and fails it. */
const isSure = (s: { if?: unknown; 'continue-on-error'?: unknown }) =>
  !s['continue-on-error'] &&
  (s.if === undefined ||
    /^\s*(?:\$\{\{\s*)?(?:always\(\)|success\(\)|!\s*cancelled\(\)|true)\s*(?:\}\})?\s*$/.test(
      String(s.if)
    ));

export function parseWorkflow({
  file,
  text,
}: {
  file: string;
  text: string;
}): Workflow {
  try {
    const { on, jobs, defaults } = workflowSchema.parse(parseYaml(text));
    const triggers =
      typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on);
    const pullRequest = triggers.includes('pull_request');
    const jobList = Object.values(jobs ?? {});
    const sureJobs = new Map<object, boolean>();
    /** A job is skipped with a job it needs; one that needs itself never runs. */
    const isJobSure = (job: (typeof jobList)[number]): boolean => {
      const known = sureJobs.get(job);
      if (known !== undefined) return known;
      sureJobs.set(job, false);
      const sure =
        isSure(job) &&
        [job.needs ?? []].flat().every((name) => {
          const needed = jobs?.[name];
          return needed !== undefined && isJobSure(needed);
        });
      sureJobs.set(job, sure);
      return sure;
    };
    const steps = jobList.flatMap((job) =>
      (job.steps ?? []).map((step) => {
        const run = { ...defaults?.run, ...job.defaults?.run };
        const dir = step['working-directory'] ?? run['working-directory'] ?? '';
        const isWindows = /windows/i.test(JSON.stringify(job['runs-on']) ?? '');
        const shell = step.shell ?? run.shell ?? (isWindows ? 'pwsh' : 'bash');
        return {
          ...step,
          shell,
          dir: path.posix.normalize(dir).replace(/^\.\/?$|\/$/, ''),
          sure:
            isJobSure(job) &&
            isSure(step) &&
            !dir.includes('$') &&
            SHELLS.test(shell),
        };
      })
    );
    const unread = [
      ...OTHER_TRIGGERS.filter((t) => triggers.includes(t)),
      ...(pullRequest
        ? [
            ...jobList.flatMap((job) => job.uses ?? []),
            ...steps.flatMap((s) =>
              s.uses && !KNOWN_ACTIONS.test(s.uses) ? [s.uses] : []
            ),
            ...steps.flatMap((s) =>
              !SHELLS.test(s.shell) ? [`shell ${s.shell}`] : []
            ),
            ...steps.flatMap((s) =>
              aliasCalls(s.run ?? '')
                .filter(
                  (c) => MAY_CHECK.test(c.name) && isPlaceUnknown(c, s.dir)
                )
                .map((c) => `${c.name} in a folder of a variable`)
            ),
          ]
        : []),
    ];
    const own = steps.flatMap(({ run, dir, sure }) =>
      run === undefined ? [] : [{ run, dir, sure }]
    );
    const runs = own.map((s) => s.run);
    return { file, pullRequest, runs, steps: own, unread };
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
/** Whether `text` has the runner as a whole command word. */
const isRun = (runner: string, text: string) =>
  new RegExp(`(^|[\\s;&|'"])${runner}($|[\\s;&|'"])`).test(text);
/** The first test runner `text` runs. */
export const runnerIn = (text: string) => RUNNERS.find((r) => isRun(r, text));

/** The package-manager runners, which may run a script in any language. */
const ALIASES = new Set(['pnpm -r test', 'npm test', 'pnpm test']);
const DIRECT_RUNNERS = RUNNERS.filter((r) => !ALIASES.has(r));

const runsOther = (text: string) =>
  [...DIRECT_RUNNERS, 'cypress', 'playwright'].some((r) => isRun(r, text));

interface Step {
  run: string;
  /** The folder it runs in. */
  dir: string;
}

interface Script extends Step {
  name: string;
}

function readScripts(step: Step, manifests: readonly Manifest[]): Script[] {
  const out: Script[] = [];
  const seen = new Set<string>();
  const todo = [step];
  // The list grows while it is read.
  for (const { run, dir } of todo)
    for (const call of aliasCalls(run))
      for (const m of packagesRun({ manifests, dir, call })) {
        const { name } = call;
        if (seen.has(`${m.dir} ${name}`)) continue;
        seen.add(`${m.dir} ${name}`);
        const own = [`pre${name}`, name, `post${name}`].map(
          (key) => m.scripts[key] ?? ''
        );
        const script = { name, run: own.join('\n').trim(), dir: m.dir };
        out.push(script);
        todo.push(script);
      }
  return out;
}

/** The scripts a step runs, also through each other, each with the folder of
 * its package. Read once for all touchpoints and tests. */
const scriptsIn = oncePer((manifests: readonly Manifest[]) => {
  const known = new Map<string, Script[]>();
  return (step: Step): Script[] => {
    const key = `${step.dir}\n${step.run}`;
    const scripts = known.get(key) ?? readScripts(step, manifests);
    known.set(key, scripts);
    return scripts;
  };
});

/** Only runs other scripts: what they do counts. */
const isOnlyAliases = (text: string) =>
  text
    .split(/&&|\|\||[;\n]/)
    .filter((part) => part.trim() !== '')
    .every((part) => aliasCalls(part).length > 0);

/** The first runner of a step that may check TypeScript of the package in
 * `dir`: not an `npm test` whose script runs Python tests and nothing else. A
 * script of a package above it may test it too. */
function runnerFor({
  step,
  dir,
  manifests,
}: {
  step: Step;
  dir: string;
  manifests: readonly Manifest[];
}): string | undefined {
  const { run } = step;
  const scripts = scriptsIn(manifests)(step).filter(
    (s) => s.dir === '' || `${dir}/`.startsWith(`${s.dir}/`)
  );
  const text = [run, ...scripts.map((s) => s.run)].join('\n');
  const direct = DIRECT_RUNNERS.find((r) => isRun(r, text));
  if (direct) return direct;
  if (!scripts.some((s) => s.name === 'test' && !isOnlyAliases(s.run)))
    return undefined;
  const names = aliasNames(run);
  const own = scripts.filter((s) => names.includes(s.name));
  const onlyPython =
    !runsOther(run) &&
    pythonStep({ run, dir: step.dir, manifests }).understood &&
    own.some((s) => s.name === 'test') &&
    own.every((s) => {
      const python = pythonStep({ run: s.run, manifests: [] });
      const isPart = s.name !== 'test' || python.runs !== null;
      return !runsOther(s.run) && python.understood && isPart;
    });
  return onlyPython
    ? undefined
    : (runnerIn(run) ?? runnerIn(text) ?? 'npm test');
}

/** What the steps of pull requests do for Python tests. `understood`: every
 * step is known to run them or not to; only then can a missing gate be absent.
 * `runs`: some step runs them, maybe elsewhere or not always. */
export function pythonCi({
  workflows,
  manifests,
  unittestFits,
}: {
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  unittestFits: boolean;
}): { understood: boolean; runs: boolean } {
  const steps = workflows.flatMap((wf) =>
    'error' in wf || !wf.pullRequest
      ? []
      : wf.steps.map((s) => pythonStep({ ...s, manifests }))
  );
  return {
    understood:
      workflows.every((wf) => !('error' in wf) && wf.unread.length === 0) &&
      steps.every(
        (s) => s.understood && (s.runs !== 'unittest' || unittestFits)
      ),
    runs: steps.some((s) => s.runs !== null),
  };
}

/** The steps that pull requests run. */
const pullRequestSteps = (workflows: readonly Workflow[]) =>
  workflows.flatMap((wf) => ('error' in wf || !wf.pullRequest ? [] : wf.steps));

/** A `validate*`, `lint*` or `check*` script may check a prompt when a program
 * it runs, also through a `.sh` file, names the prompt or its folder. That is
 * no proof, so `CL-TYPE` is unknown, and `CL-GATE` when a pull request runs
 * the script. A step of a pull request that runs such a program itself, or
 * through a script with another key, has no key to tell a check by: both are
 * unknown, also when only its command or the `.sh` file names the prompt. */
export function checkProgramNotes({
  touchpoints,
  workflows,
  manifests,
  shellTexts,
  sources,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  shellTexts: ReadonlyMap<string, string>;
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Note[] {
  const inCi = new Set(
    pullRequestSteps(workflows).flatMap(({ run, dir }) =>
      aliasCalls(run).flatMap((call) =>
        packagesRun({ manifests, dir, call }).map(
          (m) => `${m.dir} ${call.name}`
        )
      )
    )
  );
  const programsAt = (files: readonly string[], isGate: boolean) =>
    [...new Set(files)]
      .filter((file) => sources.has(file))
      .map((file) => ({
        file,
        isGate,
        names: namesIn(sources.get(file), sources),
      }));
  const withoutKey = ({
    file,
    ...script
  }: Omit<Parameters<typeof scriptParts>[0], 'shellTexts'> & {
    file: string;
  }) =>
    scriptParts({ ...script, shellTexts }).flatMap((part) => [
      {
        file: part.from ?? file,
        isGate: true,
        names: (part.from ? wordsOf : programWords)(part.text),
      },
      ...programsAt(
        codeFiles({ dir: script.dir, ...part, words: programWords }),
        true
      ),
    ]);
  const inSteps = workflows.flatMap((wf) =>
    'error' in wf || !wf.pullRequest
      ? []
      : wf.steps.flatMap(({ run: text, dir }) =>
          // Its aliases are the package scripts, read below by their keys.
          withoutKey({ file: wf.file, manifests: [], dir, text })
        )
  );
  const inScripts = manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts).flatMap((key) => {
      const text = scripts[key];
      const isGate = inCi.has(`${dir} ${key}`);
      if (!CHECK_KEY.test(key))
        return isGate
          ? withoutKey({ file: manifestFile(dir), manifests, dir, text })
          : [];
      const parts = scriptParts({ manifests, dir, text, shellTexts });
      const files = parts.flatMap((part) => codeFiles({ dir, ...part }));
      return [
        ...programsAt(files, isGate),
        ...parts.flatMap(({ text: own, from, isGuess }) =>
          from && isGuess ? [{ file: from, isGate, names: wordsOf(own) }] : []
        ),
      ];
    })
  );
  const programs = [...inScripts, ...inSteps];
  return touchpoints
    .filter((t) => t.class === 'prompt')
    .flatMap((t) => {
      const hits = programs.filter((p) => namedIn(p.names, t.file) !== null);
      const note = (rung: string, found: typeof hits) =>
        unknownNote({
          touchpointId: t.id,
          rung,
          evidence: found.map((p) => p.file),
        });
      return [
        ...note('CL-TYPE', hits),
        ...note(
          'CL-GATE',
          hits.filter((p) => p.isGate)
        ),
      ];
    });
}

/** Whether a pull-request step runs a test runner in the package of a test. */
export function runsTest({
  file,
  workflows,
  manifests,
}: {
  file: string;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
}): boolean {
  const dir = packageOf(manifests, file);
  return pullRequestSteps(workflows).some(
    (step) => runnerFor({ step, dir, manifests }) !== undefined
  );
}

/** One `CL-GATE` per workflow. A tested touchpoint (one with `CL-TEST`) is
 * attached when a `pull_request` step runs a test runner of its language,
 * itself or through the scripts of its package or of one above it. A prompt is
 * attached when such a step runs a `validate*`, `lint*` or `check*` script
 * whose text names the prompt's folder (as `CL-TYPE`). */
export function ciGateControls({
  touchpoints,
  workflows,
  manifests,
  tested,
  shellTexts,
  unittestFits = false,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  tested: ReadonlySet<string>;
  shellTexts: ReadonlyMap<string, string>;
  /** See `PythonTests`. */
  unittestFits?: boolean;
}): Control[] {
  const isPython = (t: { file: string }) => t.file.endsWith('.py');
  const allTested = touchpoints.filter((t) => tested.has(t.id));
  /** The package of each tested touchpoint in a parsed file. */
  const packages = new Map(
    allTested
      .filter((t) => !isPython(t))
      .map((t) => [t.id, packageOf(manifests, t.file)])
  );
  const prompts = touchpoints.filter((t) => t.class === 'prompt');
  /** Prompts whose folder a check script names that the call runs. */
  const checked = (dir: string, call: AliasCall) =>
    CHECK_KEY.test(call.name)
      ? packagesRun({ manifests, dir, call }).flatMap((m) => {
          const text = m.scripts[call.name];
          const script = { manifests, dir: m.dir, text, shellTexts };
          const words = scriptParts(script)
            .filter((part) => !part.isGuess)
            .flatMap((part) => wordsOf(part.text));
          return prompts.filter((p) => namedIn(words, p.file) !== null);
        })
      : [];
  return workflows
    .flatMap((wf) => {
      if ('error' in wf) return [];
      const runners = new Set<string>();
      const hit = new Set<string>();
      for (const step of wf.pullRequest ? wf.steps : []) {
        for (const call of aliasCalls(step.run)) {
          const named = checked(step.dir, call);
          if (named.length > 0) runners.add(`"${call.name}"`);
          for (const p of named) hit.add(p.id);
        }
        for (const dir of new Set(['', ...packages.values()])) {
          const runner = runnerFor({ step, dir, manifests });
          if (!runner) continue;
          runners.add(runner);
          for (const [id, own] of packages) if (own === dir) hit.add(id);
        }
      }
      for (const step of wf.pullRequest ? wf.steps : []) {
        const { runs } = pythonStep({ ...step, manifests });
        if (!step.sure || !runs || (runs === 'unittest' && !unittestFits))
          continue;
        runners.add(runs);
        for (const t of allTested.filter(isPython))
          if (step.dir === '' || t.file.startsWith(`${step.dir}/`))
            hit.add(t.id);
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
