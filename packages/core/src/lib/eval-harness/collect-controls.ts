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
  testControls,
  typeControls,
} from './detect-controls';
import { importGraph } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import type { Manifest } from './package-scripts';
import type { RepoMeta } from './repo-meta';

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
}): { touchpoints: Touchpoint[]; controls: Control[] } {
  const { manifests } = meta;
  const touchpoints = markJudges({ touchpoints: found, manifests });
  const graph = importGraph([...sources.values()]);
  const testsFound = testControls({ touchpoints, graph, tests });
  const controls = [
    ...testsFound,
    ...evalControls({ touchpoints, graph, manifests, sources }),
    ...typeControls({
      touchpoints: touchpoints.filter((t) => t.class !== 'prompt'),
      sources,
    }),
  ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { touchpoints, controls };
}
