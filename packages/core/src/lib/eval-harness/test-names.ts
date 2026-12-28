/**
 * What the test files name (paths, programs, imports): a test may check a
 * prompt or run some code in a way the import graph does not show. A name is
 * no proof, so it only makes a missing check unknown. Pure.
 */
import path from 'node:path';

import type ts from 'typescript';

import { importsOf, pathsIn, requiresOf } from './ast';
import { namedIn, namesIn } from './detect-controls';
import { runsTest, type Workflow } from './detect-gates';
import { reachedFrom } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import { CODE_FILE, type Manifest } from './package-scripts';
import { isParsed } from './required-controls';

type Sources = ReadonlyMap<string, ts.SourceFile>;

/** The files at a path a test names. Only for a test that can start a process:
 * it may run them. */
function startedBy({
  sf,
  sources,
}: {
  sf: ts.SourceFile;
  sources: Sources;
}): string[] {
  const used = [...importsOf(sf).map((i) => i.specifier), ...requiresOf(sf)];
  if (!used.some((u) => /^(?:node:)?child_process$/.test(u))) return [];
  const dir = path.posix.dirname(sf.fileName);
  return pathsIn(sf)
    .flatMap((p) => p.split(/\s+/))
    .filter((p) => CODE_FILE.test(p))
    .flatMap((p) => [path.posix.join(dir, p), path.posix.normalize(p)])
    .filter((p) => sources.has(p));
}

/** `CL-TYPE` for a prompt whose name or folder a test has in a path, and
 * `CL-GATE` when a pull request runs that test. `CL-GATE` for code that such a
 * test may start, itself or through the files it imports. */
export function testNameNotes({
  touchpoints,
  tests,
  sources,
  graph,
  workflows,
  manifests,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  tests: readonly string[];
  sources: Sources;
  graph: ReadonlyMap<string, readonly string[]>;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
}): Note[] {
  const read = tests.map((file) => {
    const sf = sources.get(file);
    return {
      file,
      inCi: runsTest({ file, workflows, manifests }),
      names: namesIn(sf, sources),
      runs: reachedFrom({
        graph,
        from: sf ? startedBy({ sf, sources }) : [],
      }),
    };
  });
  return touchpoints.flatMap((t) => {
    if (t.class !== 'prompt')
      return !isParsed(t.file)
        ? []
        : unknownNote({
            touchpointId: t.id,
            rung: 'CL-GATE',
            evidence: read
              .filter((x) => x.inCi && x.runs.has(t.file))
              .map((x) => x.file),
          });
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
