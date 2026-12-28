/**
 * The target repo's non-code files the control joins read (plan E2h):
 * manifests (name and scripts), `.ai/hooks/*.json`, `.github/workflows/*.y(a)ml`,
 * the `.sh` files scripts call, and the judge calibration with its labels;
 * other CI configs are only named.
 * Async reads only; no model, network or child process (LR2). A file that does
 * not parse is skipped and named in `problems` ("what I could not see").
 */
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import {
  type Hook,
  parseHook,
  parseWorkflow,
  type Workflow,
} from './detect-gates';
import {
  type CalibrationRecord,
  judgeCalibrationSchema,
  type LabelRow,
  labelRowSchema,
} from './judge-calibration';
import { expandAlias, type Manifest, shellFiles } from './package-scripts';
import { readIfPresent } from './sources';

export const CALIBRATION_FILE = '.ai/judge-calibration.json';

/** CI configs other than GitHub Actions: named in `problems`, never read. */
export const OTHER_CI = [
  '.gitlab-ci.yml',
  '.circleci/config.yml',
  'Jenkinsfile',
  'azure-pipelines.yml',
  'bitbucket-pipelines.yml',
  '.travis.yml',
  '.buildkite/pipeline.yml',
  '.buildkite/pipeline.yaml',
  '.circleci/config.yaml',
  'azure-pipelines.yaml',
  'appveyor.yml',
  '.appveyor.yml',
  'buildspec.yml',
  'buildspec.yaml',
  'cloudbuild.yaml',
  'cloudbuild.yml',
  '.cirrus.yml',
  '.drone.yml',
  '.semaphore/semaphore.yml',
  '.woodpecker.yml',
  '.woodpecker.yaml',
  '.woodpecker',
];

const manifestSchema = z.looseObject({
  name: z.string().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});
const DEPENDENCIES = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

export interface RepoMeta {
  manifests: Manifest[];
  hooks: Hook[];
  workflows: Workflow[];
  /** Repo-relative `.sh` path → text, for the files scripts call. */
  shellTexts: Map<string, string>;
  calibration: CalibrationRecord[];
  /** Labels file → valid rows, or null when missing or not parsed. */
  labels: Map<string, LabelRow[] | null>;
  /** CI configs that are there but not read. */
  otherCi: string[];
  problems: string[];
}

const notParsed = (file: string, error: unknown) =>
  `${file}: not parsed (${error instanceof z.ZodError ? z.prettifyError(error).split('\n')[0] : String(error)})`;

/** Sorted repo-relative files in `dir` whose names match `name`. */
async function filesIn(root: string, dir: string, name: RegExp) {
  const entries = await readdir(path.join(root, dir)).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  );
  return entries
    .filter((e) => name.test(e))
    .sort()
    .map((e) => `${dir}/${e}`);
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false
  );

/** Each file's text (files that vanished are skipped). */
async function texts(root: string, files: readonly string[]) {
  const read = await Promise.all(
    files.map(async (file) => ({ file, text: await readIfPresent(root, file) }))
  );
  return read.flatMap(({ file, text }) =>
    text === null ? [] : [{ file, text }]
  );
}

export async function readRepoMeta({
  root,
  manifestFiles,
}: {
  root: string;
  manifestFiles: readonly string[];
}): Promise<RepoMeta> {
  const problems: string[] = [];
  const manifests: Manifest[] = [];
  for (const { file, text } of await texts(root, manifestFiles)) {
    try {
      const manifest = manifestSchema.parse(JSON.parse(text));
      const { name, scripts } = manifest;
      const packages = DEPENDENCIES.flatMap((k) =>
        Object.keys(manifest[k] ?? {})
      );
      const dir =
        path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
      manifests.push({
        dir,
        ...(name ? { name } : {}),
        scripts: scripts ?? {},
        ...(packages.length > 0 ? { packages } : {}),
      });
    } catch (error) {
      problems.push(notParsed(file, error));
    }
  }
  const hookFiles = await filesIn(root, '.ai/hooks', /\.json$/);
  const hooks = (await texts(root, hookFiles)).map(parseHook);
  const workflowFiles = await filesIn(root, '.github/workflows', /\.ya?ml$/);
  const workflows = (await texts(root, workflowFiles)).map(parseWorkflow);
  for (const parsed of [...hooks, ...workflows])
    if ('error' in parsed)
      problems.push(
        `${parsed.file}: not parsed (${parsed.error.split('\n')[0]})`
      );
  const otherCi: string[] = [];
  for (const file of OTHER_CI)
    if (await exists(path.join(root, file))) {
      otherCi.push(file);
      problems.push(
        `${file}: CI config not read (only .github/workflows is), so its gates are not detected`
      );
    }
  const shellTexts = await readShells({ root, manifests, workflows });
  const calibration = await readCalibration(root, problems);
  const labels = new Map<string, LabelRow[] | null>();
  for (const file of [...new Set(calibration.map((r) => r.labelsFile))].sort())
    labels.set(file, await readLabels({ root, file, problems }));
  return {
    manifests,
    hooks,
    workflows,
    shellTexts,
    calibration,
    labels,
    otherCi,
    problems,
  };
}

/** The `.sh` files that scripts and pull requests call, and those that these
 * call in turn. */
async function readShells({
  root,
  manifests,
  workflows,
}: {
  root: string;
  manifests: readonly Manifest[];
  workflows: readonly Workflow[];
}) {
  const shellTexts = new Map<string, string>();
  const seen = new Set<string>();
  const scripts = [
    ...manifests.flatMap(({ dir, scripts: own }) =>
      Object.values(own).map((text) => ({
        dir,
        text: expandAlias({ manifests, dir, text }),
      }))
    ),
    ...workflows.flatMap((wf) =>
      'error' in wf || !wf.pullRequest
        ? []
        : wf.steps.map(({ dir, run: text }) => ({ dir, text }))
    ),
  ];
  let calls = scripts.flatMap(({ dir, text }) =>
    shellFiles({ dir, text }).map((file) => ({ dir, file }))
  );
  while (calls.length > 0) {
    const next = calls.filter(({ dir, file }) => !seen.has(`${dir} ${file}`));
    next.forEach(({ dir, file }) => seen.add(`${dir} ${file}`));
    const unread = new Set(next.map((c) => c.file));
    for (const { file, text } of await texts(root, [...unread]))
      shellTexts.set(file, text);
    calls = next.flatMap(({ dir, file: from }) => {
      const text = shellTexts.get(from);
      return text === undefined
        ? []
        : shellFiles({ dir, text, from }).map((file) => ({ dir, file }));
    });
  }
  return new Map([...shellTexts].sort(([a], [b]) => (a < b ? -1 : 1)));
}

async function readCalibration(root: string, problems: string[]) {
  const text = await readIfPresent(root, CALIBRATION_FILE);
  if (text === null) return [];
  try {
    return judgeCalibrationSchema.parse(JSON.parse(text)).records;
  } catch (error) {
    problems.push(notParsed(CALIBRATION_FILE, error));
    return [];
  }
}

/** JSONL rows; one bad line makes the whole file unusable. */
async function readLabels({
  root,
  file,
  problems,
}: {
  root: string;
  file: string;
  problems: string[];
}): Promise<LabelRow[] | null> {
  const text = await readIfPresent(root, file);
  if (text === null) return null;
  try {
    return text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => labelRowSchema.parse(JSON.parse(line)));
  } catch (error) {
    problems.push(notParsed(file, error));
    return null;
  }
}
