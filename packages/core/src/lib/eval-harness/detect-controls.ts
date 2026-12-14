/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import { reaches } from './import-graph';
import type { Touchpoint } from './inventory-schema';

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

const codeTargets = (ts: readonly Target[]) =>
  ts.filter((t) => t.class !== 'prompt');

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
