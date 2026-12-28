/**
 * Every control the detectors find in a target repo (plan E2h), with the
 * judge rule applied (E-D8, LR6): touchpoints in eval or audit entry files are
 * judges; a judge earns `CL-JUDGE` only through a calibration record for its
 * literal model id. P15 (TPR/TNR, computed from labels) and P21 (same-model
 * judge) are reported per judge. Pure: the caller reads the files.
 */
import type ts from 'typescript';

import {
  type Control,
  evalControls,
  evalNotes,
  judgeFiles,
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
} from './detect-gates';
import {
  filesByName,
  importedOtherwise,
  importersOf,
  importGraph,
  reaches,
} from './import-graph';
import { limitsInput } from './input-limits';
import type { Touchpoint } from './inventory-schema';
import {
  type CalibrationRecord,
  calibrationFor,
  computeRates,
  judgeControl,
} from './judge-calibration';
import { mcpArguments } from './mcp-arguments';
import { type Note, unknownNote } from './note';
import type { Manifest } from './package-scripts';
import type { PythonTests } from './python-tests';
import type { RepoMeta } from './repo-meta';
import { isParsed } from './required-controls';
import { testNameNotes } from './test-names';

export interface Check {
  id: 'P15' | 'P21';
  subject: string;
  computed: boolean;
  detail: string;
}

/** The modules of Node. Written out, for `node:module`, which lists them, can
 * load any module, and the harness imports nothing that can. */
const NODE_MODULE =
  /^(?:node:.*|(?:assert|async_hooks|buffer|child_process|cluster|console|constants|crypto|dgram|diagnostics_channel|dns|domain|events|fs|http|http2|https|inspector|module|net|os|path|perf_hooks|process|punycode|querystring|readline|repl|stream|string_decoder|sys|timers|tls|trace_events|tty|url|util|v8|vm|wasi|worker_threads|zlib)(?:\/.*)?)$/;

/** Each file → the files, without the tests, that may import it in a way the
 * import graph does not follow. An installed package is no file of the repo. */
function otherImporters({
  sources,
  manifests,
}: {
  sources: ReadonlyMap<string, ts.SourceFile>;
  manifests: readonly Manifest[];
}): Map<string, string[]> {
  const own = new Set(manifests.map((m) => m.name));
  const installed = new Set(
    manifests.flatMap((m) => m.packages ?? []).filter((p) => !own.has(p))
  );
  const mayBeFile = (specifier: string) =>
    !NODE_MODULE.test(specifier) &&
    !installed.has(/^(?:@[^/]+\/)?[^/]*/.exec(specifier)![0]);
  const byName = filesByName(sources.keys());
  const graph = [...sources].map(([file, sf]): [string, string[]] => [
    file,
    importedOtherwise({ sf, files: sources, byName, mayBeFile }),
  ]);
  return importersOf(new Map(graph));
}

/** Code touchpoints in the entry file of an eval or audit script are judges,
 * and so is a model's address in a helper that only those files import. An
 * entry file that the app imports too is a part of the app. */
export function markJudges({
  touchpoints,
  manifests,
  graph = new Map(),
  sources = new Map(),
}: {
  touchpoints: readonly Touchpoint[];
  manifests: readonly Manifest[];
  graph?: ReadonlyMap<string, readonly string[]>;
  sources?: ReadonlyMap<string, ts.SourceFile>;
}): Touchpoint[] {
  const judges = new Set(judgeFiles({ manifests }));
  const importers = importersOf(graph);
  const others = otherImporters({ sources, manifests });
  const isUsedByJudgesOnly = (file: string) =>
    [importers, others].every((by) =>
      (by.get(file) ?? []).every((f) => judges.has(f))
    );
  const isJudgeHelper = (file: string) =>
    importers.has(file) && isUsedByJudgesOnly(file);
  // An entry file that falls out may be the only judge that imports another.
  for (let left = -1; left !== judges.size;) {
    left = judges.size;
    for (const f of judges) if (!isUsedByJudgesOnly(f)) judges.delete(f);
  }
  return touchpoints.map((t): Touchpoint =>
    t.class !== 'prompt' &&
    (judges.has(t.file) || (t.callee === 'endpoint' && isJudgeHelper(t.file)))
      ? { ...t, role: 'judge' }
      : t
  );
}

/** P15 for a calibrated judge: TPR and TNR from its labels, only when both
 * human classes are present (otherwise one rate is undefined). */
function rateCheck(record: CalibrationRecord, meta: RepoMeta) {
  const rows = meta.labels.get(record.labelsFile);
  if (!rows)
    return {
      computed: false,
      detail: `labels ${record.labelsFile} not readable`,
    };
  const { tpr, tnr, positives, negatives } = computeRates(rows);
  if (positives === 0 || negatives === 0)
    return {
      computed: false,
      detail: `${record.modelId}: labels need at least one human-positive and one human-negative row`,
    };
  return {
    computed: true,
    detail: `${record.modelId}: TPR ${tpr.toFixed(2)}, TNR ${tnr.toFixed(2)} (${positives} positive, ${negatives} negative)`,
  };
}

/** `CL-JUDGE` controls and the P15/P21 checks, judge by judge. A judge's
 * subjects are those its file reaches by import and those its record guards;
 * P21 compares literal model ids, so it needs no calibration. */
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
      if (judge.modelId !== null && target.modelId === judge.modelId)
        checks.push({
          id: 'P21',
          subject: `${judge.id} → ${target.id}`,
          computed: true,
          detail: `same-model judge (${judge.modelId})`,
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
  tests,
  python,
  meta,
}: {
  touchpoints: readonly Touchpoint[];
  /** Parsed code and test files by repo-relative path. */
  sources: ReadonlyMap<string, ts.SourceFile>;
  tests: readonly string[];
  /** Python's own import graph and tests. */
  python?: Pick<PythonTests, 'graph' | 'tests' | 'unittestFits'>;
  meta: RepoMeta;
}): {
  touchpoints: Touchpoint[];
  controls: Control[];
  checks: Check[];
  notes: Note[];
} {
  const { manifests, hooks, workflows, shellTexts } = meta;
  const graph = new Map([
    ...importGraph([...sources.values()]),
    ...(python?.graph ?? []),
  ]);
  const touchpoints = markJudges({
    touchpoints: found,
    manifests,
    graph,
    sources,
  });
  const testsFound = testControls({
    touchpoints,
    graph,
    tests: [...tests, ...(python?.tests ?? [])],
  });
  const tested = new Set(testsFound.flatMap((c) => c.attachedTo));
  const judged = judgeResults({ touchpoints, meta, graph });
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
    unittestFits: python?.unittestFits,
  };
  const controls = [
    ...testsFound,
    ...evalControls({ touchpoints, graph, manifests, sources }),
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
    ...evalNotes({ touchpoints, manifests, sources }),
    ...typeNotes({ touchpoints, sources }),
    ...mcp.notes,
    ...safeguardNotes({ touchpoints, graph, sources }),
    ...checkProgramNotes({ touchpoints, ...meta, sources }),
    ...testNameNotes({ touchpoints, tests, sources, graph, ...meta }),
  ];
  return { touchpoints, controls, checks: judged.checks, notes };
}
