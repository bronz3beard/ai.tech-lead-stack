/**
 * What the test files name (paths, programs, imports): a test may check a
 * prompt or run some code in a way the import graph does not show. A name is
 * no proof, so it only makes a missing check unknown. Pure.
 */
import path from 'node:path';

import type ts from 'typescript';

import { importsOf, pathsIn, requiresOf } from './ast';
import { runsTest, type Workflow } from './detect-gates';
import { runsUnnamed } from './eval-reach';
import {
  filesByName,
  mayImport,
  usersOf,
  programName,
  reachedFrom,
} from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import { CODE_FILE, type Manifest } from './package-scripts';
import { namedIn, namesIn } from './prompt-names';
import { isParsed } from './required-controls';
import { type Mocks, namedBy } from './test-mocks';
import type { SettingsOf } from './test-settings';
import { isTestPath } from './walk';

type Sources = ReadonlyMap<string, ts.SourceFile>;

/** A test, and the code files it may name. */
interface Named {
  sf: ts.SourceFile;
  sources: Sources;
  byName: ReadonlyMap<string, readonly string[]>;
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

/** `CL-TYPE` for a prompt whose name or folder a test has in a path, and
 * `CL-GATE` when a pull request runs that test. `CL-GATE` for code that such a
 * test may start, name or import, itself or through the files that code
 * imports, but for the files that the test mocks. A test that runs something
 * without a name may do so for any code. */
export function testNameNotes({
  touchpoints,
  tests,
  sources,
  mocks,
  workflows,
  manifests,
  shellTexts,
  settings,
  endsBefore = () => false,
}: {
  touchpoints: readonly Pick<Touchpoint, 'id' | 'file' | 'class'>[];
  tests: readonly string[];
  sources: Sources;
  mocks: ReadonlyMap<string, Mocks>;
  workflows: readonly Workflow[];
  manifests: readonly Manifest[];
  shellTexts?: ReadonlyMap<string, string>;
  settings?: SettingsOf;
  /** Whether a test asks for the code of a call, and that leaves before it. */
  endsBefore?: (test: string, id: string) => boolean;
}): Note[] {
  const byName = filesByName(sources.keys());
  const graph = mayImport({ sources, manifests });
  const users = usersOf(graph);
  /** A test and the helpers for tests that it imports. */
  const helpersOf = (test: string) => {
    const seen = new Set([test]);
    // The set grows while it is read.
    for (const file of seen)
      for (const f of graph.get(file) ?? []) if (isTestPath(f)) seen.add(f);
    return [...seen];
  };
  const read = tests.map((file) => {
    const sf = sources.get(file);
    const without = [...(mocks.get(file)?.all ?? [])];
    let left: Set<string> | undefined;
    return {
      file,
      inCi: (changed: string) =>
        runsTest({
          file,
          changed,
          workflows,
          manifests,
          shellTexts,
          settings,
        }),
      names: namesIn(sf, sources),
      runs: sf
        ? [
            ...startedBy({ sf, sources, byName }),
            ...namedBy(sf, sources).filter((f) => !without.includes(f)),
          ]
        : [],
      runsUnnamed: helpersOf(file).some((f) => {
        const own = sources.get(f);
        return !!own && runsUnnamed(own);
      }),
      /** Whether the test still leads to `to` without what it mocks. */
      imports: (to: string, leadHere: ReadonlySet<string>) => {
        if (!leadHere.has(file)) return false;
        if (!without.some((f) => leadHere.has(f))) return true;
        left ??= reachedFrom({ graph, from: [file], without });
        return left.has(to);
      },
    };
  });
  return touchpoints.flatMap((t) => {
    if (t.class !== 'prompt') {
      if (!isParsed(t.file)) return [];
      const leadHere = reachedFrom({ graph: users, from: [t.file] });
      return unknownNote({
        touchpointId: t.id,
        rung: 'CL-GATE',
        evidence: read
          .filter(
            (x) =>
              (x.runsUnnamed ||
                x.runs.some((f) => leadHere.has(f)) ||
                x.imports(t.file, leadHere)) &&
              x.inCi(t.file)
          )
          .map(({ file }) =>
            endsBefore(file, t.id)
              ? `${file}: it ends before the model is asked`
              : file
          ),
      });
    }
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
        by.filter((x) => x.inCi(t.file))
      ),
    ];
  });
}
