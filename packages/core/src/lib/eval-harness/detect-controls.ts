/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import { reaches } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { entryFile, expandAlias, type Manifest } from './package-scripts';

export interface Control {
  id: string;
  rung: string;
  /** The file that holds the control (test, manifest, hook, workflow). */
  file: string | null;
  evidence: string;
  /** Touchpoint ids, sorted; empty when the control joins none. */
  attachedTo: string[];
}

type Target = Pick<Touchpoint, 'id' | 'file' | 'class'>;
type Graph = ReadonlyMap<string, readonly string[]>;

export const EVAL_KEY = /(^|:)eval(:|$)/;
export const JUDGE_KEY = /(^|:)(eval|audit)(:|$)/;

const manifestFile = (dir: string) =>
  dir ? `${dir}/package.json` : 'package.json';
const codeTargets = (ts: readonly Target[]) =>
  ts.filter((t) => t.class !== 'prompt');

/** The entry file of each script whose key matches `key`, one alias level. */
function scriptEntries(manifests: readonly Manifest[], key: RegExp) {
  return manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts)
      .filter((k) => key.test(k))
      .sort()
      .flatMap((k) => {
        const text = expandAlias({ manifests, dir, text: scripts[k] });
        const entry = entryFile({ dir, text });
        return entry ? [{ dir, key: k, entry }] : [];
      })
  );
}

/** One `CL-TEST` per test file that reaches at least one touchpoint file. */
export function testControls({
  touchpoints,
  graph,
  tests,
}: {
  touchpoints: readonly Target[];
  graph: Graph;
  tests: readonly string[];
}): Control[] {
  return [...tests].sort().flatMap((test) => {
    const hit = codeTargets(touchpoints).filter((t) =>
      reaches({ graph, from: test, to: t.file })
    );
    if (hit.length === 0) return [];
    const files = [...new Set(hit.map((t) => t.file))].sort();
    return [
      {
        id: `CL-TEST:${test}`,
        rung: 'CL-TEST',
        file: test,
        evidence: `imports ${files.join(', ')}`,
        attachedTo: hit.map((t) => t.id).sort(),
      },
    ];
  });
}

/** One `CL-EVAL` per eval script with an entry file; it covers the
 * touchpoints its entry reaches, never one inside the entry itself. */
export function evalControls({
  touchpoints,
  graph,
  manifests,
}: {
  touchpoints: readonly Target[];
  graph: Graph;
  manifests: readonly Manifest[];
}): Control[] {
  return scriptEntries(manifests, EVAL_KEY).map(({ dir, key, entry }) => ({
    id: `CL-EVAL:${manifestFile(dir)}:${key}`,
    rung: 'CL-EVAL',
    file: manifestFile(dir),
    evidence: `"${key}" runs ${entry}`,
    attachedTo: codeTargets(touchpoints)
      .filter(
        (t) => t.file !== entry && reaches({ graph, from: entry, to: t.file })
      )
      .map((t) => t.id)
      .sort(),
  }));
}

/** Entry files of eval and audit scripts: touchpoints there are judges. */
export function judgeFiles({ manifests }: { manifests: readonly Manifest[] }) {
  return [
    ...new Set(scriptEntries(manifests, JUDGE_KEY).map((e) => e.entry)),
  ].sort();
}
