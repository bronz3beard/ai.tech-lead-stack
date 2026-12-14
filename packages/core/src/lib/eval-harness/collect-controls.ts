/**
 * Every control the detectors find in a target repo (plan E2h), with the
 * judge rule applied (E-D8, LR6): touchpoints in eval or audit entry files are
 * judges; a judge earns `CL-JUDGE` only through a calibration record for its
 * literal model id. P15 (TPR/TNR, computed from labels) and P21 (same-model
 * judge) are reported per judge. Pure: the caller reads the files.
 */
import { judgeFiles } from './detect-controls';
import type { Touchpoint } from './inventory-schema';
import type { Manifest } from './package-scripts';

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
