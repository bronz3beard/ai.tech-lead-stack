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

import { CHECK_KEY, type Control, manifestFile } from './detect-controls';
import { globFits } from './globs';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import {
  aliasCalls,
  codeFiles,
  isPlaceUnknown,
  type Manifest,
  programWords,
  scriptOf,
  scriptParts,
  wordsOf,
} from './package-scripts';
import { namedIn, namesIn } from './prompt-names';
import { parseProblem } from './parse-problem';
import { pythonStep } from './python-ci';
import type { PythonTests } from './python-tests';
import { hasTest, isProgram } from './test-files';
import {
  isGiven,
  mayTakeOther,
  runnersOf,
  runsOf,
  type Step,
  stepRuns,
} from './test-runs';
import type { SettingsOf } from './test-settings';
import { isTest } from './walk';

export type Workflow =
  | {
      file: string;
      pullRequest: boolean;
      runs: string[];
      /** The same steps for Python: where each runs, and whether every pull
       * request runs it and fails with it. */
      steps: Step[];
      /** What a pull request may run that is not read: actions outside the
       * known ones, reusable workflows, another shell or trigger. */
      unread: string[];
      /** Set when some pull requests may not start it: see `runsOn`. */
      filter?: Filter;
    }
  | { file: string; error: string };
type When = 'always' | 'never' | 'maybe';
interface Filter {
  /** By its events and branches. */
  when: When;
  /** What `paths` and `paths-ignore` list. */
  paths?: string[];
  ignored?: string[];
}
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
              with: z.unknown().optional(),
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

const list = z
  .union([z.string().transform((s) => [s]), z.array(z.coerce.string())])
  .optional();
const triggerSchema = z
  .looseObject({
    types: list,
    branches: list,
    'branches-ignore': list,
    paths: list,
    'paths-ignore': list,
  })
  .nullish();

const message = (error: unknown) => parseProblem(error).join('\n');

/** Actions that set up a job, upload files or scan code: they run no tests. */
const KNOWN_ACTIONS = new RegExp(
  `^(?:${[
    'actions/(?:checkout|cache|setup-[\\w-]+|(?:upload|download)-artifact)',
    'github/codeql-action/[\\w-]+',
    'astral-sh/(?:setup-uv|ruff-action)',
    'snok/install-poetry',
    'pnpm/action-setup',
    'codecov/codecov-action',
    'ruby/setup-ruby',
    'shivammathur/setup-php',
    'ramsey/composer-install',
    'dtolnay/rust-toolchain',
    'actions-rust-lang/setup-rust-toolchain',
    'Swatinem/rust-cache',
    'gradle/actions/(?:setup-gradle|wrapper-validation)',
    'erlef/setup-beam',
    'dart-lang/setup-dart',
    'subosito/flutter-action',
    'swift-actions/setup-swift',
    'golangci/golangci-lint-action',
  ].join('|')})(?:/[\\w-]+)?@`
);
/** An older `setup-gradle` also runs the tasks in its `arguments`. */
const hasArguments = ({ with: inputs }: { with?: unknown }) =>
  typeof inputs === 'object' && inputs !== null && 'arguments' in inputs;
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
    /^\s*(?:\$\{\{\s*)?(?:always\(\)|success\(\)|!\s*cancelled\(\)|true|github\.event_name\s*==\s*'pull_request')\s*(?:\}\})?\s*$/.test(
      String(s.if)
    ));

/** Whether a pattern of a filter fits: `*` stays in a folder, `**` does not.
 * Null for one with other signs, or with more to try than is worth it. */
function fits(pattern: string, text: string): boolean | null {
  const stars = pattern.match(/\*+/g) ?? [];
  if (/[?+[\]\\]|\*{3}/.test(pattern) || stars.length > 3) return null;
  if (text.length > 500) return null;
  const source = pattern
    .replace(/[\\.^${}()|]/g, '\\$&')
    .replace(/\*\*\/?|\*/g, (s) =>
      s === '*' ? '[^/]*' : s === '**' ? '.*' : '(?:.*/)?'
    );
  return new RegExp(`^${source}$`, 's').test(text);
}
/** Of a list in which the last pattern that fits decides. */
const included = (patterns: readonly string[], text: string): When =>
  patterns.reduce<When>((state, p) => {
    const isNot = p.startsWith('!');
    const isFit = fits(isNot ? p.slice(1) : p, text);
    if (isFit === null) return (state === 'always') === isNot ? 'maybe' : state;
    return isFit ? (isNot ? 'never' : 'always') : state;
  }, 'never');

/** Where pull requests usually go; the files do not say it. */
const BASES = ['main', 'master', 'develop', 'dev', 'trunk'];
/** More patterns than this are not tried. */
const MAX_PATTERNS = 200;

/** The filter of a `pull_request` trigger; none when it leaves nothing out. */
function filterOf(trigger: unknown): Filter | undefined {
  const t = triggerSchema.parse(trigger) ?? {};
  const { types, branches, paths, 'paths-ignore': ignored } = t;
  const notTo = [
    ...(t['branches-ignore'] ?? []),
    ...(branches ?? []).flatMap((b) => (b.startsWith('!') ? b.slice(1) : [])),
  ];
  const isLong = [branches, notTo, paths, ignored].some(
    (l) => l && l.length > MAX_PATTERNS
  );
  if (isLong) return { when: 'maybe' };
  const isUsual =
    (!types || ['opened', 'synchronize'].every((e) => types.includes(e))) &&
    (!branches || BASES.some((b) => included(branches, b) === 'always')) &&
    !notTo.some((p) => BASES.some((b) => fits(p, b) !== false));
  const when = isUsual
    ? 'always'
    : types?.every((e) => e === 'closed')
      ? 'never'
      : 'maybe';
  return isUsual && !paths && !ignored ? undefined : { when, paths, ignored };
}

/** Whether a pull request that changes `file` starts the workflow. */
export function runsOn(workflow: Workflow, file: string): When {
  if ('error' in workflow) return 'maybe';
  if (!workflow.pullRequest) return 'never';
  if (!workflow.filter) return 'always';
  const { when, paths, ignored = [] } = workflow.filter;
  const left = ignored.map((p) => fits(p, file));
  const all: When[] = [
    when,
    paths ? included(paths, file) : 'always',
    left.includes(true) ? 'never' : left.includes(null) ? 'maybe' : 'always',
  ];
  return (
    all.find((w) => w === 'never') ?? all.find((w) => w === 'maybe') ?? 'always'
  );
}

/** Variables that change which tests a tool runs, however they are set. */
const CHANGES_TESTS =
  /\b(?:GOFLAGS|MAVEN_ARGS|SPEC_OPTS|PYTEST_ADDOPTS|NEXTEST_\w+|VSTest\w+)\b|\b(?:MAVEN|GRADLE)_OPTS\b.{0,300}(?:skip|test)/i;

export function parseWorkflow({
  file,
  text,
}: {
  file: string;
  text: string;
}): Workflow {
  try {
    const { on, jobs, defaults } = workflowSchema.parse(parseYaml(text));
    const runsAll = !CHANGES_TESTS.test(text);
    const triggers =
      typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on);
    const pullRequest = triggers.includes('pull_request');
    const byName = new Map(Object.entries(jobs ?? {}));
    const jobList = [...byName.values()];
    const sureJobs = new Map<object, boolean>();
    /** A job is skipped with a job it needs; one that needs itself never runs. */
    const isJobSure = (job: (typeof jobList)[number]): boolean => {
      const known = sureJobs.get(job);
      if (known !== undefined) return known;
      sureJobs.set(job, false);
      const sure =
        isSure(job) &&
        [job.needs ?? []].flat().every((name) => {
          const needed = byName.get(name);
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
            runsAll &&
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
              s.uses && (!KNOWN_ACTIONS.test(s.uses) || hasArguments(s))
                ? [s.uses]
                : []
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
    const filter =
      typeof on === 'object' && !Array.isArray(on) && pullRequest
        ? filterOf(on.pull_request)
        : undefined;
    return { file, pullRequest, runs, steps: own, unread, filter };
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
        h.diffContains.some((glob) => globFits(glob, t.file))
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

/** The commands with Python tests in all workflows, also under a condition: a
 * test that one of them names by its path is a test that the project runs. */
export const pythonRuns = ({
  workflows,
  manifests,
}: {
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
}) =>
  workflows
    .flatMap((wf) => ('error' in wf ? [] : wf.steps))
    .flatMap((step) => pythonStep({ ...step, manifests }).commands);

/** The steps that pull requests run. */
const stepsOf = (wf: Workflow) =>
  'error' in wf || !wf.pullRequest ? [] : wf.steps;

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
  /** Each script that pull requests run, with the workflows that do. */
  const inCi = new Map<string, Workflow[]>();
  for (const wf of workflows)
    for (const step of stepsOf(wf))
      for (const { dir, name } of runsOf(step, { manifests, shellTexts })
        .scripts) {
        const key = `${dir} ${name}`;
        inCi.set(key, [...(inCi.get(key) ?? []), wf]);
      }
  const programsAt = (files: readonly string[], gates: readonly Workflow[]) =>
    [...new Set(files)]
      .filter((file) => sources.has(file))
      .map((file) => ({
        file,
        gates,
        names: namesIn(sources.get(file), sources),
      }));
  const withoutKey = ({
    file,
    gates,
    ...script
  }: Omit<Parameters<typeof scriptParts>[0], 'shellTexts'> & {
    file: string;
    gates: readonly Workflow[];
  }) =>
    scriptParts({ ...script, shellTexts }).flatMap((part) => [
      {
        file: part.from ?? file,
        gates,
        names: (part.from ? wordsOf : programWords)(part.text),
      },
      ...programsAt(
        codeFiles({ dir: script.dir, ...part, words: programWords }),
        gates
      ),
    ]);
  const inSteps = workflows.flatMap((wf) =>
    stepsOf(wf).flatMap(({ run: text, dir }) =>
      // Its aliases are the package scripts, read below by their keys.
      withoutKey({ file: wf.file, gates: [wf], manifests: [], dir, text })
    )
  );
  const inScripts = manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts).flatMap((key) => {
      const text = scripts[key];
      const gates = inCi.get(`${dir} ${key}`) ?? [];
      const file = manifestFile(dir);
      if (!CHECK_KEY.test(key))
        return gates.length > 0
          ? withoutKey({ file, gates, manifests, dir, text })
          : [];
      const parts = scriptParts({ manifests, dir, text, shellTexts });
      const files = parts.flatMap((part) => codeFiles({ dir, ...part }));
      return [
        ...programsAt(files, gates),
        ...parts.flatMap(({ text: own, from, isGuess }) =>
          from && isGuess ? [{ file: from, gates, names: wordsOf(own) }] : []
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
          hits.filter((p) =>
            p.gates.some((wf) => runsOn(wf, t.file) !== 'never')
          )
        ),
      ];
    });
}

/** Whether a pull request that changes `changed` may run the test `file`. */
export function runsTest({
  file,
  changed = file,
  workflows,
  manifests,
  shellTexts = NO_SHELLS,
  settings,
}: {
  file: string;
  changed?: string;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  shellTexts?: ReadonlyMap<string, string>;
  settings?: SettingsOf;
}): boolean {
  const repo = { manifests, shellTexts, settings };
  return workflows.some(
    (wf) =>
      runsOn(wf, changed) !== 'never' &&
      stepsOf(wf).some((step) => stepRuns(step, file, repo) !== 'no')
  );
}
const NO_SHELLS: ReadonlyMap<string, string> = new Map();

/** The files with tests that have no usual name for one, and that a pull request
 * may run. Of a file without a test Node makes one test. */
export function otherTests({
  sources,
  workflows,
  ...repo
}: {
  sources: ReadonlyMap<string, ts.SourceFile>;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  shellTexts: ReadonlyMap<string, string>;
  settings: SettingsOf;
}): string[] {
  const runners = workflows
    .flatMap(stepsOf)
    .flatMap((step) => runsOf(step, repo).runners);
  return [...sources].flatMap(([file, sf]) => {
    if (isTest(file)) return [];
    const isTaken = hasTest(sf)
      ? runners.some((r) => mayTakeOther(r, file))
      : isProgram(sf) &&
        runners.some((r) => r.name === 'node --test' && isGiven(r, file));
    return isTaken ? [file] : [];
  });
}

interface GateInput {
  touchpoints: readonly (Pick<Touchpoint, 'id' | 'file' | 'class'> &
    Partial<Pick<Touchpoint, 'line'>>)[];
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  tested: ReadonlySet<string>;
  /** The test files of each tested touchpoint. */
  testsOf?: ReadonlyMap<string, readonly string[]>;
  shellTexts: ReadonlyMap<string, string>;
  /** What the settings of the test runners say. */
  settings?: SettingsOf;
  /** See `PythonTests`. */
  unittestFits?: boolean;
  proves?: PythonTests['proves'];
}

/** What the steps of each workflow do for the touchpoints: `yes` for a check
 * that every change of the file runs and that fails the workflow. */
function gatesOf({
  touchpoints,
  workflows,
  manifests,
  tested,
  testsOf,
  shellTexts,
  settings,
  unittestFits = false,
  proves = () => () => true,
}: GateInput) {
  const repo = { manifests, shellTexts, settings };
  const allTested = touchpoints.filter((t) => tested.has(t.id));
  const prompts = touchpoints.filter((t) => t.class === 'prompt');
  /** The prompts whose folder a check script names. */
  const checked = ({ dir, name }: { dir: string; name: string }) => {
    if (!CHECK_KEY.test(name)) return [];
    const text =
      scriptOf(
        manifests.find((m) => m.dir === dir),
        name
      ) ?? '';
    const words = scriptParts({ ...repo, dir, text })
      .filter((part) => !part.isGuess)
      .flatMap((part) => wordsOf(part.text));
    return prompts.filter((p) => namedIn(words, p.file) !== null);
  };
  return workflows.flatMap((wf) => {
    if ('error' in wf) return [];
    const runners = new Set<string>();
    const sure = new Set<string>();
    const maybe = new Set<string>();
    const add = (t: { id: string; file: string }, isSure: boolean) => {
      const when = runsOn(wf, t.file);
      if (when !== 'never')
        (isSure && when === 'always' ? sure : maybe).add(t.id);
    };
    for (const step of stepsOf(wf)) {
      for (const script of runsOf(step, repo).scripts) {
        const named = checked(script);
        if (named.length > 0) runners.add(`"${script.name}"`);
        for (const p of named) add(p, script.isSure);
      }
      for (const runner of runnersOf(step, repo)) runners.add(runner);
      const pythons = pythonStep({ ...step, manifests }).commands.filter(
        (run) => step.sure && (!run.isUnittest || unittestFits)
      );
      for (const run of pythons)
        runners.add(run.isUnittest ? 'unittest' : 'pytest');
      for (const t of allTested) {
        const files = testsOf?.get(t.id) ?? [t.file];
        if (t.file.endsWith('.py')) {
          if (pythons.length > 0)
            add(
              t,
              pythons.some((run) => files.some((f) => proves(f, { run })(t)))
            );
          continue;
        }
        const answers = files.map((file) => stepRuns(step, file, repo));
        if (answers.some((a) => a !== 'no')) add(t, answers.includes('yes'));
      }
    }
    return [{ wf, runners, sure, maybe }];
  });
}

/** One `CL-GATE` per workflow. A tested touchpoint (one with `CL-TEST`) is
 * attached when a `pull_request` step runs one of its tests, itself or through
 * package scripts and `.sh` files. A prompt is attached when such a step runs a
 * `validate*`, `lint*` or `check*` script whose text names the prompt's folder
 * (as `CL-TYPE`). */
export const ciGateControls = (input: GateInput): Control[] =>
  gatesOf(input)
    .map(({ wf, runners, sure }) => ({
      id: `CL-GATE:${wf.file}`,
      rung: 'CL-GATE',
      file: wf.file,
      evidence: !wf.pullRequest
        ? 'not triggered by pull_request'
        : `pull_request runs ${[...runners].sort().join(', ') || 'no test runner'}`,
      attachedTo: [...sure].sort(),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** `CL-GATE` is unknown where a workflow may run the check, but need not. */
export const ciGateNotes = (input: GateInput): Note[] =>
  gatesOf(input).flatMap(({ wf, maybe }) =>
    [...maybe].flatMap((touchpointId) =>
      unknownNote({ touchpointId, rung: 'CL-GATE', evidence: [wf.file] })
    )
  );
