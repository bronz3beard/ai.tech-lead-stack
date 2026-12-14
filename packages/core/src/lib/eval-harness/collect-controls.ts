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
  judgeFiles,
  promptTypeControls,
  testControls,
  typeControls,
} from './detect-controls';
import { ciGateControls, hookControls } from './detect-gates';
import { importGraph } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import {
  calibrationFor,
  computeRates,
  judgeControl,
} from './judge-calibration';
import type { Manifest } from './package-scripts';
import type { RepoMeta } from './repo-meta';

export interface Check {
  id: 'P15' | 'P21';
  subject: string;
  computed: boolean;
  detail: string;
}

/** Code touchpoints in the entry file of an eval or audit script are judges. */
export function markJudges({
  touchpoints,
  manifests,
}: {
  touchpoints: readonly Touchpoint[];
  manifests: readonly Manifest[];
}): Touchpoint[] {
  const judges = new Set(judgeFiles({ manifests }));
  return touchpoints.map((t): Touchpoint =>
    t.class !== 'prompt' && judges.has(t.file) ? { ...t, role: 'judge' } : t
  );
}

/** `CL-JUDGE` controls and the P15/P21 checks, judge by judge. */
function judgeResults(touchpoints: readonly Touchpoint[], meta: RepoMeta) {
  const controls: Control[] = [];
  const checks: Check[] = [];
  for (const judge of touchpoints.filter((t) => t.role === 'judge')) {
    const found = calibrationFor({ judge, records: meta.calibration });
    if ('reason' in found) {
      checks.push({
        id: 'P15',
        subject: judge.id,
        computed: false,
        detail: found.reason,
      });
      continue;
    }
    const { record } = found;
    const rows = meta.labels.get(record.labelsFile);
    const rates = rows ? computeRates(rows) : null;
    checks.push({
      id: 'P15',
      subject: judge.id,
      computed: rates !== null,
      detail: rates
        ? `${record.modelId}: TPR ${rates.tpr.toFixed(2)}, TNR ${rates.tnr.toFixed(2)} (${rates.positives} positive, ${rates.negatives} negative)`
        : `labels ${record.labelsFile} not readable`,
    });
    const targets = touchpoints.filter(
      (t) => t.role === 'subject' && record.guards.includes(t.file)
    );
    for (const target of targets) {
      const result = judgeControl({
        judge,
        target,
        records: meta.calibration,
        labels: meta.labels,
      });
      if ('control' in result) controls.push(result.control);
      if (target.modelId === judge.modelId)
        checks.push({
          id: 'P21',
          subject: `${judge.id} → ${target.id}`,
          computed: true,
          detail: `same-model judge (${judge.modelId})`,
        });
    }
  }
  return { controls, checks };
}

export function collectControls({
  touchpoints: found,
  sources,
  tests,
  meta,
}: {
  touchpoints: readonly Touchpoint[];
  /** Parsed code and test files by repo-relative path. */
  sources: ReadonlyMap<string, ts.SourceFile>;
  tests: readonly string[];
  meta: RepoMeta;
}): { touchpoints: Touchpoint[]; controls: Control[]; checks: Check[] } {
  const { manifests, hooks, workflows, shellTexts } = meta;
  const touchpoints = markJudges({ touchpoints: found, manifests });
  const graph = importGraph([...sources.values()]);
  const testsFound = testControls({ touchpoints, graph, tests });
  const tested = new Set(testsFound.flatMap((c) => c.attachedTo));
  const judged = judgeResults(touchpoints, meta);
  const controls = [
    ...testsFound,
    ...evalControls({ touchpoints, graph, manifests, sources }),
    ...typeControls({
      touchpoints: touchpoints.filter((t) => t.class !== 'prompt'),
      sources,
    }),
    ...promptTypeControls({ touchpoints, manifests, shellTexts }),
    ...hookControls({ touchpoints, hooks }),
    ...ciGateControls({
      touchpoints,
      workflows,
      manifests,
      tested,
      shellTexts,
    }),
    ...judged.controls,
  ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { touchpoints, controls, checks: judged.checks };
}
