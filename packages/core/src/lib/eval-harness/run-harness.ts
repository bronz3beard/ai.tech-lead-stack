/**
 * One eval-harness run on a target repo (plan E2h): inventory, repo meta,
 * controls, the producers' outputs, then the graph, written to
 * `<root>/.tls/output/eval-harness/<date>/graph.json` through the safe `.tls`
 * writer. Async reads and writes only; no model, network or child process.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { listFiles } from '../stack/scan';
import { assertTlsFolder, readTlsFile, writeTlsFile } from '../tls-files';
import { TLS_OUTPUT } from '../tls-output';
import { collectControls } from './collect-controls';
import { unreadOptions } from './detect-direct-calls';
import { unreadOutputs } from './detect-sdk-calls';
import { readDataFiles } from './empty-cases';
import { runsEval } from './eval-runs';
import { flowVerdicts } from './flow-verdicts';
import { buildGraph } from './graph';
import { RETRO_SOURCE } from './graph-joins';
import {
  GRAPH_SCHEMA_VERSION,
  type GraphFile,
  graphFileSchema,
} from './graph-schema';
import { reaches, withPackages } from './import-graph';
import { buildInventory } from './inventory';
import type { InventoryFile, Touchpoint } from './inventory-schema';
import { evalEvidence, judgeNotes, openFiles } from './language-checks';
import { languageOf } from './language-links';
import { isProjectFile } from './language-runs';
import { controlsOf, languageVerdicts, notesOf } from './language-verdicts';
import { pythonCi, pythonRuns } from './detect-gates';
import { unknownNote } from './note';
import { mayCheckPrompt } from './prompt-evidence';
import { pythonTests } from './python-tests';
import { readCapped, readUnparsed } from './read-capped';
import { readSources } from './read-sources';
import { CALIBRATION_FILE, readRepoMeta } from './repo-meta';
import { assertTableIdsInLadder, type LadderRungs } from './required-controls';
import { ENTRIES_DIR, readRetroEntries } from './retro-entries';
import {
  readAiImpact,
  readFindingsSources,
  readIfPresent,
  type SourceStatus,
} from './sources';
import { isTestPath, walk } from './walk';

export const OUTPUT_DIR = `${TLS_OUTPUT}/eval-harness`;

const isPythonCall = (t: Pick<Touchpoint, 'class' | 'file'>) =>
  t.class !== 'prompt' && t.file.endsWith('.py');
/** The folders with a `pyproject.toml` or `setup.py`. */
const pythonProjects = (stack: InventoryFile['stack']) =>
  stack
    .flatMap((l) => (l.id === 'python' ? l.manifests : []))
    .filter((m) => /(?:^|\/)(?:pyproject\.toml|setup\.py)$/.test(m))
    .map((m) => path.posix.dirname(m).replace(/^\.$/, ''));

export async function runHarness({
  root,
  mode,
  ladder,
  now,
}: {
  root: string;
  mode: InventoryFile['mode'];
  ladder: LadderRungs & { reviewedAt: string };
  now: Date;
}): Promise<GraphFile> {
  assertTableIdsInLadder(ladder);
  const walked = await walk(root);
  const { code, tests, manifests } = walked;
  const others = await readUnparsed({ root, ...walked });
  const parsed = await readSources({ root, files: code });
  const parsedTests = await readSources({ root, files: tests });
  const meta = await readRepoMeta({ root, manifestFiles: manifests });
  const inventory = await buildInventory({
    root,
    mode,
    walked,
    others,
    parsed,
    manifests: meta.manifests,
  });
  const texts = [...others.code, ...others.tests];
  const open = openFiles(texts);
  const configs = await readCapped({ root, files: walked.pythonConfigs });
  const python = pythonTests({
    texts,
    unread: others.unread,
    configs,
    projects: pythonProjects(inventory.stack),
    calls: inventory.touchpoints.filter(isPythonCall),
    runs: pythonRuns(meta),
  });
  const sources = withPackages(
    new Map(
      [...parsed.sources, ...parsedTests.sources].map((sf) => [sf.fileName, sf])
    ),
    meta.manifests
  );
  const tasks = await readCapped({ root, files: walked.taskFiles });
  const testSettings = await readCapped({ root, files: walked.testSettings });
  const files = await listFiles(root);
  const found = collectControls({
    touchpoints: inventory.touchpoints,
    sources,
    tests,
    python,
    meta,
    testSettings: testSettings.texts,
    dataFiles: await readDataFiles({ root, files, sources }),
    evalFiles: [
      ...walked.evalFiles.map((file) => ({
        file,
        run: /\.(?:ba|z)?sh$/.test(file)
          ? texts.find((t) => t.file === file)?.text
          : undefined,
      })),
      ...tasks.texts
        .filter((t) => runsEval(t.text))
        .map(({ file }) => ({ file })),
    ].filter(({ file }) => !open.has(file)),
  });
  const findings = await readFindingsSources(root);
  const aiImpact = await readAiImpact(root);
  const retro = await readRetroEntries(root);
  const retroSource: SourceStatus = {
    id: RETRO_SOURCE,
    status: retro.status,
    file: retro.status === 'not-enabled' ? null : ENTRIES_DIR,
    command: null,
    errors: retro.errors.map((e) => `${e.file}: ${e.errors[0] ?? 'invalid'}`),
  };
  const mayCheck = mayCheckPrompt({
    texts,
    unread: others.unread,
  });
  const ci = pythonCi({ ...meta, ...python });
  const tested = new Set(
    found.controls
      .filter((c) => c.rung === 'CL-TEST')
      .flatMap((c) => c.attachedTo)
  );
  // A file whose tests may run in CI some other way, or prove nothing for it,
  // stays unknown.
  const testsOf = (file: string) =>
    python.tests.filter((from) =>
      reaches({ graph: python.graph, from, to: file })
    );
  const maybeGated = new Map(
    (ci.runs ? inventory.touchpoints.filter(isPythonCall) : [])
      .map((t) => [t.file, testsOf(t.file)] as const)
      .filter(([, tests]) => tests.length > 0)
  );
  const seenGates = new Set(
    others.code
      .map((t) => t.file)
      .filter(
        (f) =>
          f.endsWith('.py') &&
          ci.understood &&
          meta.otherCi.length === 0 &&
          !maybeGated.has(f) &&
          !python.mayReach(f)
      )
  );
  const calls = { touchpoints: inventory.touchpoints, sources };
  // One in a language, such as `mix.exs`, is read as code.
  const projectFiles = files.filter((f) => isProjectFile(f) && !languageOf(f));
  const projects = await readCapped({ root, files: projectFiles });
  const readProjects = new Set(projects.texts.map((t) => t.file));
  const evals = evalEvidence({
    files,
    texts: [
      ...texts,
      ...[...sources].map(([file, sf]) => ({ file, text: sf.text })),
    ],
    settings: [
      ...configs.texts,
      ...meta.workflows.flatMap((wf) =>
        'error' in wf
          ? []
          : [{ file: wf.file, text: [...wf.runs, ...wf.unread].join('\n') }]
      ),
    ],
    manifests: meta.manifests,
    records: meta.calibration,
  });
  const inCode = flowVerdicts({
    touchpoints: found.touchpoints,
    texts: others.code,
    unread: others.unread.filter((f) => !isTestPath(f)),
  });
  const verdicts = [
    ...languageVerdicts({
      ...meta,
      evals,
      pythonLinks: python.graph,
      pythonProves: python.proves,
      touchpoints: found.touchpoints,
      texts: [...texts, ...projects.texts],
      unread: [
        ...others.unread,
        ...projectFiles.filter((f) => !readProjects.has(f)),
      ],
      otherTests: tests.flatMap((file) => {
        const text = sources.get(file)?.text;
        return text === undefined ? [] : [{ file, text }];
      }),
    }),
    ...inCode,
  ];
  return buildGraph({
    generatedAt: now.toISOString(),
    inventory,
    ladder,
    ...found,
    controls: [...found.controls, ...controlsOf(verdicts)].sort((a, b) =>
      a.id < b.id ? -1 : 1
    ),
    met: inCode.filter((v) => v.state === 'present'),
    notes: [
      ...found.notes,
      ...inventory.touchpoints
        .filter((t) => !tested.has(t.id))
        .flatMap((t) =>
          unknownNote({
            touchpointId: t.id,
            rung: 'CL-GATE',
            evidence: maybeGated.get(t.file) ?? [],
          })
        ),
      ...notesOf(verdicts),
      ...judgeNotes({
        touchpoints: found.touchpoints,
        judges:
          (await readIfPresent(root, CALIBRATION_FILE)) === null
            ? []
            : [CALIBRATION_FILE],
      }),
    ],
    sources: [...findings.sources, aiImpact.source, retroSource],
    findings: findings.findings,
    aiImpact: aiImpact.summary,
    retroEntries: retro.entries,
    unreadOptions: new Set([...unreadOptions(calls), ...unreadOutputs(calls)]),
    unseenPrompts: new Set(
      walked.prompts.filter((p) => meta.manifests.length === 0 || mayCheck(p))
    ),
    seenGates,
    problems: [
      ...parsedTests.skipped.sort(),
      ...inventory.limits,
      ...projects.skipped,
      ...meta.problems,
      ...tasks.skipped,
    ],
  });
}

/** Writes one output file for the run's UTC date; returns its absolute path. */
export async function writeOutput({
  root,
  now,
  name,
  text,
}: {
  root: string;
  now: Date;
  name: string;
  text: string;
}): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  const file = path.join(path.relative('.tls', OUTPUT_DIR), day, name);
  return writeTlsFile({ root, file, data: text });
}

const versionSchema = z.looseObject({ schemaVersion: z.number() });

/** The newest dated `graph.json` under the output folder, schema-checked; a
 * dated folder without one (an interrupted run) is skipped. Nothing is listed
 * or read through a link, and no error quotes the file. */
export async function readLatestGraph(root: string): Promise<GraphFile> {
  const dir = path.join(root, OUTPUT_DIR);
  await assertTlsFolder({ root, dir });
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const dates = names.filter((n) => z.iso.date().safeParse(n).success);
  for (const date of dates.sort().reverse()) {
    const file = path.join(dir, date, 'graph.json');
    const text = await readTlsFile({
      root,
      file: path.relative(path.join(root, '.tls'), file),
    });
    if (text === undefined) continue;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`${file}: not JSON`);
    }
    const version = versionSchema.safeParse(json);
    if (version.success && version.data.schemaVersion !== GRAPH_SCHEMA_VERSION)
      throw new Error(
        `${file} was written by another version of eval-harness; run \`eval-harness run\` again`
      );
    return graphFileSchema.parse(json);
  }
  throw new Error(
    `no graph.json under ${OUTPUT_DIR}; run \`eval-harness run\` first`
  );
}
