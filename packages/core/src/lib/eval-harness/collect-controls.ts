/**
 * Every control the detectors find in a target repo (plan E2h), with the
 * judge rule applied (E-D8, LR6): touchpoints in the entry files of evals are
 * judges, and those of an audit that a calibration record names; a judge earns `CL-JUDGE` only through a calibration record for its
 * literal model id. P15 (TPR/TNR, computed from labels) and P21 (same-model
 * judge) are reported per judge. Pure: the caller reads the files.
 */
import path from 'node:path';

import type ts from 'typescript';

import {
  type Control,
  evalControls,
  evalNotes,
  promptTypeControls,
  testControls,
  typeControls,
  typeNotes,
} from './detect-controls';
import {
  checkProgramNotes,
  ciGateControls,
  ciGateNotes,
  hookControls,
  otherTests,
} from './detect-gates';
import { askersIn, unjudgedEvals } from './answer-ends';
import { asksForReal, looksAtAnswer } from './checked-answers';
import { type DataFiles, overNothing } from './empty-cases';
import {
  EVAL_KEY,
  evalDoubts,
  evalRuns,
  JUDGE_KEY,
  type OtherEval,
} from './eval-runs';
import {
  importersOf,
  importGraph,
  importTargets,
  mayImport,
  reaches,
  usersOf,
  withPackages,
} from './import-graph';
import { limitsInput } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import {
  type CalibrationRecord,
  calibrationFor,
  judgeControl,
  ratesIn,
} from './judge-calibration';
import { mcpArguments } from './mcp-arguments';
import { type Note, unknownNote } from './note';
import { CODE_FILE, type Manifest } from './package-scripts';
import type { PythonTests } from './python-tests';
import type { RepoMeta } from './repo-meta';
import { isParsed } from './required-controls';
import { runsOfTests, withSetups } from './runner-setups';
import { hasOpenLine, hasTest, isOpen } from './test-files';
import { mocksOf } from './test-mocks';
import { testNameNotes } from './test-names';
import { settingsOf, type SettingsOf } from './test-settings';
import { takenByTool } from './tests-taken';
import { isEvalFile } from './walk';
import { surelyRuns } from './way-to-call';
import { keptAnswers } from './written-answers';

export interface Check {
  id: 'P15' | 'P21';
  subject: string;
  computed: boolean;
  detail: string;
}

interface Repository {
  manifests: readonly Manifest[];
  graph?: ReadonlyMap<string, readonly string[]>;
  sources?: ReadonlyMap<string, ts.SourceFile>;
  shellTexts?: ReadonlyMap<string, string>;
  tests?: readonly string[];
  settings?: SettingsOf;
}
type Place = Pick<Touchpoint, 'class' | 'file' | 'callee'>;

/** The folders above a file, the nearest first; the root is `.`. */
const foldersOf = (file: string): string[] => {
  const dir = path.posix.dirname(file);
  return dir === '.' ? [dir] : [dir, ...foldersOf(dir)];
};

/** Which files hold judges: the entry files of eval scripts, and for a model's
 * address a helper that only those files import. An audit may be a part of the
 * product, so its file is a judge only when a calibration record names it.
 * `mayJudge` has the files that look like evals too, and the helpers in their
 * folders that no other file imports. A file that the app imports is a part of
 * the app. */
function judgesIn({
  manifests,
  graph = new Map(),
  sources = new Map(),
  records = [],
  ...repository
}: Repository & { records?: readonly CalibrationRecord[] }) {
  const runs = evalRuns({ key: JUDGE_KEY, manifests, sources, ...repository });
  const importers = importersOf(graph);
  const others = importersOf(mayImport({ sources, manifests }));
  const isUsedOnlyBy = (files: ReadonlySet<string>, file: string) =>
    [importers, others].every((by) =>
      (by.get(file) ?? []).every((f) => files.has(f))
    );
  const withoutApp = (all: Iterable<string>) => {
    const files = new Set(all);
    // A file that falls out may be the only one here that imports another.
    for (let left = -1; left !== files.size;) {
      left = files.size;
      for (const f of files) if (!isUsedOnlyBy(files, f)) files.delete(f);
    }
    return files;
  };
  const named = withoutApp(runs.flatMap((run) => run.entries));
  const evals = runs.filter((run) => EVAL_KEY.test(run.key));
  const sure = new Set([
    ...evals.flatMap((run) => run.entries),
    ...records.map((r) => r.judgeFile),
  ]);
  const judges = new Set([...named].filter((file) => sure.has(file)));
  const mayJudge = withoutApp([
    ...runs.flatMap((run) => [...run.entries, ...run.maybe]),
    ...[...sources.keys()].filter(isEvalFile),
  ]);
  const folders = new Set([...mayJudge].map((f) => path.posix.dirname(f)));
  const isBeside = (file: string) => {
    const [own, ...above] = foldersOf(file);
    return folders.has(own) || above.some((f) => f !== '.' && folders.has(f));
  };
  // Their helpers, and the helpers of those: the set grows while it is read.
  for (const user of mayJudge)
    for (const file of graph.get(user) ?? [])
      if (isBeside(file) && isUsedOnlyBy(mayJudge, file)) mayJudge.add(file);
  const isIn = (files: ReadonlySet<string>, t: Place) =>
    t.class !== 'prompt' &&
    (files.has(t.file) ||
      (t.callee === 'endpoint' &&
        importers.has(t.file) &&
        isUsedOnlyBy(files, t.file)));
  return {
    isJudge: (t: Place) => isIn(judges, t),
    mayBeJudge: (t: Place) => mayJudge.has(t.file) || isIn(named, t),
    mayJudge,
  };
}

/** The touchpoints, with the judges among them marked. */
export function markJudges({
  touchpoints,
  judges,
  ...repository
}: Repository & {
  touchpoints: readonly Touchpoint[];
  judges?: Pick<ReturnType<typeof judgesIn>, 'isJudge'>;
}): Touchpoint[] {
  const { isJudge } = judges ?? judgesIn(repository);
  return touchpoints.map((t): Touchpoint =>
    isJudge(t) ? { ...t, role: 'judge' } : t
  );
}

/** A touchpoint in a file that looks like an eval, or that an audit runs, may be
 * a judge, which needs no eval, judge or gate of its own. A record of a measured judge counts for nothing
 * when no script surely runs that judge, but it may run some other way. */
function judgeNotes({
  touchpoints,
  mayBeJudge,
  records,
  sources,
}: {
  touchpoints: readonly Touchpoint[];
  mayBeJudge: (t: Place) => boolean;
  records: readonly CalibrationRecord[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Note[] {
  const judges = new Set(
    touchpoints.flatMap((t) => (t.role === 'judge' ? [t.file] : []))
  );
  const unsure = records.filter(
    ({ judgeFile: file }) =>
      !judges.has(file) && (sources.has(file) || !CODE_FILE.test(file))
  );
  return touchpoints
    .filter((t) => t.role === 'subject' && t.class !== 'prompt')
    .flatMap((t) => {
      const own = mayBeJudge(t) ? [t.file] : [];
      const measured = unsure.filter((r) => r.guards.includes(t.file));
      return [
        ...unknownNote({
          touchpointId: t.id,
          rung: 'CL-JUDGE',
          evidence: [...own, ...measured.map((r) => r.judgeFile)],
        }),
        ...['CL-EVAL', 'CL-GATE'].flatMap((rung) =>
          unknownNote({ touchpointId: t.id, rung, evidence: own })
        ),
      ];
    });
}

/** P15 for a calibrated judge: TPR and TNR from its labels. */
function rateCheck(record: CalibrationRecord, meta: RepoMeta) {
  const rows = meta.labels.get(record.labelsFile);
  if (!rows)
    return {
      computed: false,
      detail: `labels ${record.labelsFile} not readable`,
    };
  const { computed, detail } = ratesIn(rows);
  return { computed, detail: `${record.modelId}: ${detail}` };
}

/** `CL-JUDGE` controls and the P15/P21 checks, judge by judge. A judge's
 * subjects are those its file reaches by import and those its record guards;
 * P21 compares literal model ids, so it needs no calibration; a judge without
 * one has the model of its record. */
function judgeResults({
  touchpoints,
  meta,
  graph,
}: {
  touchpoints: readonly Touchpoint[];
  meta: RepoMeta;
  graph: ReadonlyMap<string, readonly string[]>;
}) {
  const controls: Control[] = [];
  const checks: Check[] = [];
  for (const judge of touchpoints.filter((t) => t.role === 'judge')) {
    const found = calibrationFor({ judge, records: meta.calibration });
    const guards = 'record' in found ? found.record.guards : [];
    const judgeModel =
      judge.modelId ?? ('record' in found ? found.record.modelId : null);
    const subjects = touchpoints.filter(
      (t) =>
        t.role === 'subject' &&
        (guards.includes(t.file) ||
          reaches({ graph, from: judge.file, to: t.file }))
    );
    checks.push({
      id: 'P15',
      subject: judge.id,
      ...('record' in found
        ? rateCheck(found.record, meta)
        : { computed: false, detail: found.reason }),
    });
    for (const target of subjects) {
      if (judgeModel !== null && target.modelId === judgeModel)
        checks.push({
          id: 'P21',
          subject: `${judge.id} → ${target.id}`,
          computed: true,
          detail: `same-model judge (${judgeModel})`,
        });
      if (!guards.includes(target.file)) continue;
      const result = judgeControl({
        judge,
        target,
        records: meta.calibration,
        labels: meta.labels,
      });
      if ('control' in result) controls.push(result.control);
    }
  }
  return { controls, checks };
}

/** A CI file or step that is not read may gate every parsed file and prompt. */
function unreadCiNotes({
  touchpoints,
  meta,
}: {
  touchpoints: readonly Touchpoint[];
  meta: RepoMeta;
}): Note[] {
  const evidence = [
    ...meta.otherCi,
    ...meta.workflows.flatMap((wf) =>
      'error' in wf || wf.unread.length > 0 ? [wf.file] : []
    ),
  ];
  return touchpoints
    .filter((t) => t.class === 'prompt' || isParsed(t.file))
    .flatMap((t) =>
      unknownNote({ touchpointId: t.id, rung: 'CL-GATE', evidence })
    );
}

/** A limit on a part of the input may be enough. A file that imports the call
 * and limits an input may limit this one. What a `fetch` sends is not read, so
 * it may be limited too. A retry that need not run may do so. */
function safeguardNotes({
  touchpoints,
  graph,
  sources,
}: {
  touchpoints: readonly Touchpoint[];
  graph: ReadonlyMap<string, readonly string[]>;
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Note[] {
  const importers = importersOf(graph);
  return touchpoints.flatMap((t) => {
    const hasPart = (safeguard: string) =>
      t.safeguardEvidence.some((e) => e.isPart && e.safeguard === safeguard);
    const here = [`${t.file}:${t.line}`];
    return [
      ...unknownNote({
        touchpointId: t.id,
        rung: 'LR7-context-budget',
        evidence: [
          ...(t.callee === 'fetch' || hasPart('context-budget') ? here : []),
          ...(importers.get(t.file) ?? []).filter(
            (f) => sources.has(f) && limitsInput(sources.get(f)!)
          ),
        ],
      }),
      ...unknownNote({
        touchpointId: t.id,
        rung: 'LR7-retry',
        evidence: hasPart('retry') ? here : [],
      }),
    ];
  });
}

export function collectControls({
  touchpoints: found,
  sources,
  tests: named,
  python,
  meta,
  testSettings = [],
  evalFiles,
  dataFiles,
}: {
  touchpoints: readonly Touchpoint[];
  /** Parsed code and test files by repo-relative path. */
  sources: ReadonlyMap<string, ts.SourceFile>;
  tests: readonly string[];
  /** Python's own import graph and tests. */
  python?: Pick<PythonTests, 'graph' | 'tests' | 'proves' | 'unittestFits'>;
  meta: RepoMeta;
  /** Settings of test runners in files that are not code. */
  testSettings?: readonly { file: string; text: string }[];
  evalFiles?: readonly OtherEval[];
  /** The files with cases that the code names. */
  dataFiles?: DataFiles;
}): {
  touchpoints: Touchpoint[];
  controls: Control[];
  checks: Check[];
  notes: Note[];
} {
  const { manifests, hooks, workflows, shellTexts } = meta;
  const graph = new Map([
    ...importGraph([...sources.values()], sources),
    ...(python?.graph ?? []),
  ]);
  const settings = settingsOf({ sources, manifests, texts: testSettings });
  const repository = { manifests, sources, shellTexts, tests: named, settings };
  const tests = [...named, ...otherTests({ ...repository, workflows })];
  const records = meta.calibration;
  const inEvals = judgesIn({ graph, records, ...repository });
  const touchpoints = markJudges({
    touchpoints: found,
    judges: inEvals,
    manifests,
  });
  const evals = evalRuns(repository);
  const mocks = mocksOf({ ...repository, tests, graph });
  const mocksInEvals = withSetups({
    runs: evals.flatMap((run) => [...(run.settings ?? [])]),
    mocks,
    graph,
    sources,
  });
  // A file that a person still has to write proves nothing, so for the tests, evals
  // and judges it is not there. With a written test beside the open line it may prove
  // something: surely when that line is in another test, which alone is left out.
  const unwritten = new Set<string>();
  const unproven = new Set<string>();
  for (const file of [
    ...tests,
    ...inEvals.mayJudge,
    ...evals.flatMap((run) => run.entries),
  ]) {
    const sf = sources.get(file);
    if (!sf || !hasOpenLine(sf)) continue;
    if (!hasTest(sf)) unwritten.add(file);
    if (!hasTest(sf) || isOpen(sf)) unproven.add(file);
  }
  const without = <T>(
    files: ReadonlySet<string>,
    byFile: ReadonlyMap<string, T>
  ) => new Map([...byFile].filter(([file]) => !files.has(file)));
  const proof = {
    graph: without(unproven, graph),
    sources: withPackages(without(unproven, sources), manifests),
  };
  const written = withPackages(without(unwritten, sources), manifests);
  const idle = overNothing({ sources, dataFiles });
  const testsFound = testControls({
    touchpoints,
    tests: [...tests, ...(python?.tests ?? [])],
    mocks,
    idle,
    ...proof,
    proves: (test) =>
      python?.tests.includes(test) ? python.proves(test) : () => true,
  });
  const tested = new Set(testsFound.flatMap((c) => c.attachedTo));
  const judged = judgeResults({
    touchpoints: touchpoints.filter((t) => !unproven.has(t.file)),
    meta,
    graph: proof.graph,
  });
  const mcp = mcpArguments({ touchpoints, sources, graph });
  const testsOf = new Map<string, string[]>();
  for (const { file, attachedTo } of testsFound)
    for (const id of attachedTo)
      testsOf.set(id, [...(testsOf.get(id) ?? []), file ?? '']);
  const gates = {
    touchpoints,
    workflows,
    manifests,
    tested,
    testsOf,
    shellTexts,
    settings,
    unittestFits: python?.unittestFits,
    proves: python?.proves,
  };
  const isTaken = takenByTool({ ...repository, workflows });
  const imported = mayImport(repository);
  const ways = {
    touchpoints,
    sources,
    graph: imported,
    targets: importTargets(repository),
  };
  const asksIn = askersIn(ways);
  const askers = { sources, asksIn };
  const isTest = new Set(tests);
  const proving = new Set(testsFound.map((c) => c.file));
  const mocksInTests = withSetups({
    runs: runsOfTests(
      tests.filter((file) => proving.has(file)),
      repository
    ),
    mocks,
    graph,
    sources,
  });
  const runsOf = surelyRuns({ ...proof, isIdle: idle.isIdle });
  const asksModel = (from: string) => {
    const mocks = mocksInTests.get(from);
    return touchpoints.some(runsOf({ from, mocks, isMeasured: true }));
  };
  // Each test is asked about many calls, and following it takes long.
  const asked = new Map<string, ReturnType<typeof runsOf>>();
  const endsBefore = (from: string, id: string) => {
    if (testsOf.get(id)?.includes(from)) return false;
    const asks =
      asked.get(from) ??
      runsOf({ from, mocks: mocks.get(from), isFollowed: false });
    asked.set(from, asks);
    return touchpoints.some((t) => t.id === id && asks(t));
  };
  const whyNot = unjudgedEvals({
    ...ways,
    entries: evals.flatMap((run) => run.entries),
    asksIn,
    // What is not parsed may read any file.
    isKept: evalFiles?.length
      ? undefined
      : keptAnswers({
          sources,
          texts: [
            ...manifests.flatMap((m) => Object.values(m.scripts)),
            ...shellTexts.values(),
            ...workflows.flatMap((wf) => ('error' in wf ? [] : wf.runs)),
          ],
        }),
  });
  const controls = [
    // A test that its tool may leave out is no proof, but a pull request may run
    // it, so the gates look at it too.
    ...testsFound.filter(({ file }) => !file || isTaken(file)),
    ...evalControls({
      touchpoints,
      evals,
      mocks: mocksInEvals,
      idle,
      whyNot,
      ...proof,
    }),
    ...typeControls({
      touchpoints: touchpoints.filter((t) => t.class !== 'prompt'),
      sources,
    }),
    ...mcp.controls,
    ...promptTypeControls({ touchpoints, manifests, shellTexts }),
    ...hookControls({ touchpoints, hooks }),
    ...ciGateControls(gates),
    ...judged.controls,
  ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const notes = [
    ...unreadCiNotes({ touchpoints, meta }),
    ...ciGateNotes(gates),
    ...evalNotes({
      touchpoints,
      evals,
      doubts: evalDoubts({
        evals,
        unwritten,
        workflows,
        evalFiles,
        mocks: mocksInTests,
        checksAnswer: (sf) => {
          const { fileName: file } = sf;
          if (!isTest.has(file)) return looksAtAnswer(sf, askers);
          return asksForReal(sf, askers) && asksModel(file);
        },
        ...repository,
      }),
      sources: written,
      mocks: mocksInEvals,
      users: usersOf(imported),
      idle,
      whyNot,
    }),
    ...judgeNotes({
      touchpoints,
      mayBeJudge: inEvals.mayBeJudge,
      records,
      sources,
    }),
    ...typeNotes({ touchpoints, sources }),
    ...mcp.notes,
    ...safeguardNotes({ touchpoints, graph, sources }),
    ...checkProgramNotes({ touchpoints, ...meta, sources }),
    ...testNameNotes({
      touchpoints,
      mocks,
      ...meta,
      ...repository,
      tests,
      sources: written,
      endsBefore,
    }),
  ];
  return { touchpoints, controls, checks: judged.checks, notes };
}
