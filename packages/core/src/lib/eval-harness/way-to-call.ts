/**
 * Whether a test or an eval surely runs something on the way to a call. Pure.
 */
import type ts from 'typescript';

import { callsByLine } from './ast';
import { reaches, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { isRun, sureUses } from './sure-uses';

/** A call, with its place when it is in code that is parsed. */
export type Place = Pick<Touchpoint, 'file'> &
  Partial<Pick<Touchpoint, 'line'>>;

export function surelyRuns({
  graph,
  sources,
}: {
  graph: ReadonlyMap<string, readonly string[]>;
  sources: ReadonlyMap<string, ts.SourceFile>;
}): (way: { from: string; to: Place; without?: Iterable<string> }) => boolean {
  return ({ from, to, without }) => {
    if (!reaches({ graph, from, to: to.file, without })) return false;
    const [test, code] = [sources.get(from), sources.get(to.file)];
    if (!test || !code || to.line === undefined) return true;
    // It runs when its file is loaded.
    if (
      callsByLine(code)
        .get(to.line)
        ?.some((c) => isRun(c.node))
    )
      return true;
    return sureUses(test).some(({ specifier }) => {
      const file = resolveImport({ from, specifier, files: sources });
      return (
        !!file &&
        (file === to.file ||
          reaches({ graph, from: file, to: to.file, without }))
      );
    });
  };
}
