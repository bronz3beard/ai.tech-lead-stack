/**
 * The target repo's non-code files the control joins read (plan E2h):
 * manifests (name and scripts), `.ai/hooks/*.json`, `.github/workflows/*.y(a)ml`,
 * the `.sh` files scripts call, and the judge calibration with its labels;
 * other CI configs are only named.
 * Async reads only; no model, network or child process (LR2). A file that does
 * not parse or cannot be read is skipped and named in `problems` ("what I could not see").
 */
import { access, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';
import { z } from 'zod';

import { inSkippedDir } from '../stack/scan';
import {
  type Hook,
  parseHook,
  parseWorkflow,
  type Workflow,
} from './detect-gates';
import { isInGit, mayBeIgnored } from './git-ignored';
import {
  type CalibrationRecord,
  judgeCalibrationSchema,
  type LabelRow,
  labelRowSchema,
} from './judge-calibration';
import {
  expandAlias,
  type Manifest,
  PLACE,
  programFiles,
  shellFiles,
  under,
} from './package-scripts';
import { parseProblem } from './parse-problem';
import { readIfPresent } from './sources';
import { SETTINGS_KEYS } from './test-settings';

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
  `${file}: not parsed (${parseProblem(error)[0]})`;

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

/** Not there, also below a file that is no folder. */
const isGone = (error: unknown) =>
  ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

const short = (name: string) =>
  name.length > 80 ? `${name.slice(0, 80)}…` : name;

/** Whether a program is in the repository, or may be once it is built: into a
 * folder that is not read, or beside its source. Node finds `x.js` by `x`. */
async function isThere(root: string, file: string): Promise<boolean> {
  if (inSkippedDir(file)) return true;
  const names = ['', '.js', '.ts', '.cjs', '/index.js', '/index.ts'];
  for (const name of [...names.map((n) => file + n), file.replace(/js$/, 'ts')])
    try {
      await access(path.join(root, name));
      return true;
    } catch (error) {
      if (!isGone(error)) return true;
    }
  return false;
}

/** Leaves out the scripts whose program is not there: they check nothing. */
async function dropBroken({
  root,
  manifests,
  problems,
}: {
  root: string;
  manifests: readonly Manifest[];
  problems: string[];
}) {
  for (const { dir, scripts } of manifests)
    for (const [key, text] of Object.entries(scripts))
      for (const file of programFiles({ dir, text }))
        if (key in scripts && !(await isThere(root, file))) {
          delete scripts[key];
          problems.push(
            `${path.posix.join(dir, 'package.json')}: "${short(key)}" is not counted (${short(file)} is not there)`
          );
        }
}

/** The text of a `.sh` file. Its name comes from a script, so it may be a
 * folder, a device or a link to another place: only a plain file of this
 * repository is read. */
async function readShell(root: string, file: string): Promise<string> {
  const top = await realpath(root);
  const real = await realpath(path.join(root, file));
  if (!real.startsWith(`${top}${path.sep}`))
    throw new Error('a link out of the repository');
  if (!(await stat(real)).isFile()) throw new Error('not a plain file');
  return readFile(real, 'utf8');
}

const tsconfigSchema = z.looseObject({
  extends: z.unknown().optional(),
  compilerOptions: z
    .looseObject({
      baseUrl: z.string().optional(),
      paths: z.record(z.string(), z.array(z.string())).optional(),
    })
    .optional(),
});
/** The `paths` of the `tsconfig.json` in a folder, or of a file of the repository
 * that it extends; nothing when there is no such file. */
async function aliasesIn(root: string, dir: string) {
  let file = path.posix.join(dir, 'tsconfig.json');
  // No settings are put together from more files.
  for (let left = 5; left > 0; left -= 1) {
    const text = await readShell(root, file).catch(() => null);
    if (text === null) break;
    const { config } = ts.parseConfigFileTextToJson(file, text);
    const { data } = tsconfigSchema.safeParse(config);
    const { paths, baseUrl = '.' } = data?.compilerOptions ?? {};
    const at = path.posix.join(path.posix.dirname(file), baseUrl);
    if (paths)
      return Object.fromEntries(
        Object.entries(paths).map(([name, to]) => [
          name,
          to.flatMap((place) => under(at, place) ?? []),
        ])
      );
    const base = data?.extends;
    if (typeof base !== 'string' || !base.startsWith('.')) return {};
    file = path.posix
      .join(path.posix.dirname(file), base)
      .replace(/(?<!\.json)$/, '.json');
  }
  return undefined;
}

/** Each file's text. A file that is not there is skipped; one that cannot be
 * read is named in `problems`, so that it does not end the run. */
async function texts({
  root,
  files,
  problems,
  read = readIfPresent,
}: {
  root: string;
  files: readonly string[];
  problems: string[];
  read?: (root: string, file: string) => Promise<string | null>;
}): Promise<{ file: string; text: string }[]> {
  const found = await Promise.all(
    files.map(async (file) => {
      try {
        return { file, text: await read(root, file), problem: null };
      } catch (error) {
        const { code, message } = error as NodeJS.ErrnoException;
        const problem = isGone(error)
          ? null
          : `${short(file)}: not read (${code ?? message})`;
        return { file, text: null, problem };
      }
    })
  );
  problems.push(...found.flatMap((f) => f.problem ?? []));
  return found.flatMap(({ file, text }) =>
    text === null ? [] : [{ file, text }]
  );
}

/** Those `package.json` files that everyone has who has the repository. One that
 * git ignores is on this computer only, so no pull request runs its scripts.
 * Without git all of them count. The recipes ask this too: they and the scan
 * see the same packages. */
export async function sharedManifests({
  root,
  files,
  isIgnored,
}: {
  root: string;
  files: readonly string[];
  /** From `mayBeIgnored`. */
  isIgnored: (file: string) => Promise<boolean>;
}): Promise<string[]> {
  if (!(await isInGit(root))) return [...files];
  const shared: string[] = [];
  for (const file of files) if (!(await isIgnored(file))) shared.push(file);
  return shared;
}

const textsIn = (value: unknown): string[] =>
  typeof value === 'object' && value !== null
    ? Object.values(value).flatMap(textsIn)
    : typeof value === 'string'
      ? [value]
      : [];
/** What a package gives under its name, by `exports`, else by `main`. Where it has
 * more than one file for a name (`{ import: …, types: … }`), none is known. */
function entriesOf({
  name,
  main,
  exports: given,
}: Record<string, unknown>): Record<string, string> {
  const isByName =
    typeof given === 'object' && Object.keys(given ?? {})[0]?.startsWith('.');
  const all = isByName ? given! : { '.': given === undefined ? main : given };
  return Object.fromEntries(
    Object.entries(all).flatMap(([key, value]) => {
      const [file, ...others] = new Set(textsIn(value));
      const isOne = name && file && others.length === 0 && !key.includes('*');
      return isOne ? [[`${name}${key.slice(1)}`, file]] : [];
    })
  );
}

/** Each `package.json` that parses, with the scripts whose program is there;
 * `problems` names the others. */
export async function manifestsOf({
  root,
  files,
}: {
  root: string;
  files: readonly { file: string; text: string }[];
}): Promise<Pick<RepoMeta, 'manifests' | 'problems'>> {
  const problems: string[] = [];
  const manifests: Manifest[] = [];
  for (const { file, text } of files) {
    try {
      const manifest = manifestSchema.parse(JSON.parse(text));
      const { name, scripts } = manifest;
      const listed = DEPENDENCIES.flatMap((k) =>
        Object.entries(manifest[k] ?? {})
      );
      const packages = listed.map(([name]) => name);
      const places = listed.filter(([, value]) => PLACE.test(String(value)));
      const entries = entriesOf(manifest);
      const settings = SETTINGS_KEYS.filter((k) => k in manifest);
      const dir =
        path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
      manifests.push({
        dir,
        ...(name ? { name } : {}),
        scripts: scripts ?? {},
        ...(packages.length > 0 ? { packages } : {}),
        ...(places.length > 0 ? { places: Object.fromEntries(places) } : {}),
        ...(Object.keys(entries).length > 0 ? { entries } : {}),
        ...(settings.length > 0
          ? {
              settings: Object.fromEntries(
                settings.map((k) => [k, manifest[k]])
              ),
            }
          : {}),
      });
    } catch (error) {
      problems.push(notParsed(file, error));
    }
  }
  await dropBroken({ root, manifests, problems });
  return { manifests, problems };
}

export async function readRepoMeta({
  root,
  manifestFiles,
}: {
  root: string;
  manifestFiles: readonly string[];
}): Promise<RepoMeta> {
  const shared = await sharedManifests({
    root,
    files: manifestFiles,
    isIgnored: await mayBeIgnored(root),
  });
  const problems = manifestFiles
    .filter((file) => !shared.includes(file))
    .map((file) => `${short(file)}: not counted (git seems to ignore it)`);
  const read = await texts({ root, files: shared, problems });
  const { manifests, problems: notRead } = await manifestsOf({
    root,
    files: read,
  });
  problems.push(...notRead);
  for (const manifest of manifests) {
    const aliases = await aliasesIn(root, manifest.dir);
    if (aliases) manifest.aliases = aliases;
  }
  const hookFiles = await filesIn(root, '.ai/hooks', /\.json$/);
  const hooks = (await texts({ root, files: hookFiles, problems })).map(
    parseHook
  );
  const workflowFiles = await filesIn(root, '.github/workflows', /\.ya?ml$/);
  const workflows = (await texts({ root, files: workflowFiles, problems })).map(
    parseWorkflow
  );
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
  const shellTexts = await readShells({ root, manifests, workflows, problems });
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
  problems,
}: {
  root: string;
  manifests: readonly Manifest[];
  workflows: readonly Workflow[];
  problems: string[];
}) {
  const shellTexts = new Map<string, string>();
  const seen = new Set<string>();
  /** Two packages may call the same file. */
  const unreadable: string[] = [];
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
    for (const { file, text } of await texts({
      root,
      files: [...unread],
      problems: unreadable,
      read: readShell,
    }))
      shellTexts.set(file, text);
    calls = next.flatMap(({ dir, file: from }) => {
      const text = shellTexts.get(from);
      return text === undefined
        ? []
        : shellFiles({ dir, text, from }).map((file) => ({ dir, file }));
    });
  }
  problems.push(...new Set(unreadable));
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
