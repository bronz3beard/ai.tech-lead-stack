/**
 * Whether a test is one that its own test tool takes. The settings of the tool
 * may leave it out (`exclude` in a `vitest.config.ts`), and then it proves
 * nothing. They are those of the scripts and steps that start the tool, or, when
 * none does, those that it finds by itself. Pure.
 */
import type ts from 'typescript';

import { importsOf, oncePer } from './ast';
import type { Workflow } from './detect-gates';
import { type Repo, type Runner, runnersIn } from './test-runs';
import type { SettingsOf } from './test-settings';

/** The package that a test imports → the tool that runs it. */
const TOOL_OF: ReadonlyMap<string, string> = new Map([
  ['vitest', 'vitest'],
  ['@jest/globals', 'jest'],
  ['@playwright/test', 'playwright test'],
  ['bun:test', 'bun test'],
  ['node:test', 'node --test'],
  ['ava', 'ava'],
  ['mocha', 'mocha'],
]);
/** The tool of a test; none for one that uses only `it` and `expect`. */
const toolOf = oncePer((sf: ts.SourceFile): string | null => {
  const [own] = importsOf(sf).flatMap((i) => TOOL_OF.get(i.specifier) ?? []);
  return own ?? (/\bjest\.\w/.test(sf.text) ? 'jest' : null);
});
/** Their tests import them. */
const IS_IMPORTED = /^(?:playwright test|ava|node --test)$/;
const mayRun = ({ name }: Runner, tool: string | null) =>
  tool === null
    ? !IS_IMPORTED.test(name)
    : name === tool || (tool === 'jest' && name === 'react-scripts test');

const isIn = (file: string, folder: string) =>
  /^\.?$/.test(folder) || file.startsWith(`${folder}/`);

export function takenByTool({
  sources,
  workflows,
  ...repo
}: Repo & {
  settings: SettingsOf;
  sources: ReadonlyMap<string, ts.SourceFile>;
  workflows: readonly Workflow[];
}): (test: string) => boolean {
  const { manifests, shellTexts, settings } = repo;
  const texts = [
    ...manifests.flatMap(({ dir, scripts }) =>
      Object.values(scripts).map((run) => ({ run, dir }))
    ),
    ...workflows.flatMap((wf) => ('error' in wf ? [] : wf.steps)),
    ...[...shellTexts.values()].map((run) => ({ run, dir: '' })),
  ];
  // Many scripts start the same tool with the same settings.
  const runners = new Map(
    texts
      .flatMap((text) => runnersIn(text, repo))
      .map((r) => [JSON.stringify([r.name, r.at, r.tests.configs]), r])
  );
  return (test) => {
    const sf = sources.get(test);
    if (!sf) return true;
    const tool = toolOf(sf);
    const own = [...runners.values()].filter(
      (r) => r.at !== null && isIn(test, r.at) && mayRun(r, tool)
    );
    if (own.length > 0) return own.some((r) => r.takes?.(test) ?? true);
    if (tool === null) return true;
    const folders = manifests.map((m) => m.dir).filter((d) => isIn(test, d));
    return (folders.length > 0 ? folders : ['']).some((at) =>
      settings({ name: tool, at, given: [] })(test)
    );
  };
}
