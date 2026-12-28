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
import { reachedFrom, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import { CODE_FILE, type Manifest } from './package-scripts';
import { isParsed } from './required-controls';
import { isTestPath } from './walk';

type Sources = ReadonlyMap<string, ts.SourceFile>;

/** A test, and the code files it may name. */
interface Named {
  sf: ts.SourceFile;
  sources: Sources;
  byName: ReadonlyMap<string, readonly string[]>;
}

/** A file's name without its extension; for `index` and `main`, its folder's. */
function programName(file: string): string {
  const own = path.posix.basename(file).replace(CODE_FILE, '');
  const folder = path.posix.basename(path.posix.dirname(file));
  return ['index', 'main'].includes(own) ? folder : own;
}

/** The code files by `programName`. */
function filesByName(sources: Sources): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of sources.keys()) {
    if (isTestPath(file)) continue;
    const name = programName(file);
    out.set(name, [...(out.get(name) ?? []), file]);
  }
  return out;
}

/** The files a test may start: those at a path it names, else (a built bundle)
 * every file of that name. Only for a test that can start a process. */
function startedBy({ sf, sources, byName }: Named): string[] {
  const used = [...importsOf(sf).map((i) => i.specifier), ...requiresOf(sf)];
  if (!used.some((u) => /^(?:node:)?child_process$/.test(u))) return [];
  const dir = path.posix.dirname(sf.fileName);
  const words = pathsIn(sf).flatMap((p) => p.split(/\s+/));
  const programs = [...new Set(words)]
    .filter((p) => CODE_FILE.test(p))
    .map((name) => ({
      name,
      file: [path.posix.join(dir, name), path.posix.normalize(name)].find((f) =>
        sources.has(f)
      ),
    }));
  const exact = programs.filter((p) => p.file !== undefined);
  // `join('..', 'a.mjs')` also gives `a.mjs`, and `run('node', 'a.mjs')`
  // `node/a.mjs`: the same path, so no other file of that name is meant.
  const isSame = (name: string) =>
    exact.some(
      (p) => p.name.endsWith(`/${name}`) || name.endsWith(`/${p.name}`)
    );
  return programs.flatMap(({ name, file }) => {
    if (file !== undefined) return [file];
    return isSame(name) ? [] : (byName.get(programName(name)) ?? []);
  });
}

/** The files a test imports in a way the import graph does not follow: the
 * target of a relative `require`, and every file with the last name of a path
 * alias (`@/`, `~/`, `#`), because the alias settings are not read. */
function importedOtherwise({ sf, sources, byName }: Named): string[] {
  const required = requiresOf(sf).map((specifier) =>
    resolveImport({ from: sf.fileName, specifier, files: sources })
  );
  const aliased = importsOf(sf)
    .map((i) => /^(?:[@~]\/|#)(.+)$/.exec(i.specifier)?.[1])
    .flatMap((p) => (p ? (byName.get(programName(p)) ?? []) : []));
  return [...required.filter((p) => p !== null), ...aliased];
}

/** `CL-TYPE` for a prompt whose name or folder a test has in a path, and
 * `CL-GATE` when a pull request runs that test. `CL-GATE` for code that such a
 * test may start or import, itself or through the files that code imports. */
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
  const byName = filesByName(sources);
  const read = tests.map((file) => {
    const sf = sources.get(file);
    return {
      file,
      inCi: runsTest({ file, workflows, manifests }),
      names: namesIn(sf, sources),
      runs: reachedFrom({
        graph,
        from: sf
          ? [startedBy, importedOtherwise].flatMap((files) =>
              files({ sf, sources, byName })
            )
          : [],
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
