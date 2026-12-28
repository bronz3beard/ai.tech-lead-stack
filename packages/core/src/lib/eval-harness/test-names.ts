/**
 * What the test files name (paths, programs, imports): a test may check a
 * prompt or run some code in a way the import graph does not show. A name is
 * no proof, so it only makes a missing check unknown. Pure.
 */
import type ts from 'typescript';

import { namedIn, namesIn } from './detect-controls';
import { runsTest, type Workflow } from './detect-gates';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import type { Manifest } from './package-scripts';

/** `CL-TYPE` for a prompt whose name or folder a test has in a path, and
 * `CL-GATE` when a pull request runs that test. */
export function testNameNotes({
  touchpoints,
  tests,
  sources,
  workflows,
  manifests,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  tests: readonly string[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
}): Note[] {
  const read = tests.map((file) => ({
    file,
    inCi: runsTest({ file, workflows, manifests }),
    names: namesIn(sources.get(file), sources),
  }));
  return touchpoints.flatMap((t) => {
    if (t.class !== 'prompt') return [];
    const by = read.filter((x) => namedIn(x.names, t.file) !== null);
    const note = (rung: string, found: typeof by) =>
      unknownNote({
        touchpointId: t.id,
        rung,
        evidence: found.map((x) => x.file),
      });
    return [
      ...note('CL-TYPE', by),
      ...note(
        'CL-GATE',
        by.filter((x) => x.inCi)
      ),
    ];
  });
}
