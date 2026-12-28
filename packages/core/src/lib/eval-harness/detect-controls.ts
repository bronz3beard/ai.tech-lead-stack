/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import ts from 'typescript';

import { importsOf, lineOf } from './ast';
import { callAt } from './detect-direct-calls';
import { enclosingFunction, parseOfResult } from './detect-safeguards';
import { reaches, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import path from 'node:path';

import {
  entryFile,
  expandAlias,
  type Manifest,
  shellFiles,
} from './package-scripts';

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

/** String literals in a file or a part of it. */
function literalsIn(root: ts.Node | undefined): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) out.push(node.text);
    ts.forEachChild(node, visit);
  };
  if (root) visit(root);
  return out;
}

/** The strings in the top-level `const`s that `sf` imports by name from
 * another scanned file, also inside a list or an object. */
function importedText(
  sf: ts.SourceFile | undefined,
  sources: ReadonlyMap<string, ts.SourceFile>
): string[] {
  if (!sf) return [];
  return importsOf(sf).flatMap(({ specifier, named }) => {
    const from = sf.fileName;
    const file = resolveImport({ from, specifier, files: sources });
    const names = new Set(named.map((n) => n.imported));
    return [...(file ? sources.get(file)!.statements : [])]
      .filter(ts.isVariableStatement)
      .map((s) => s.declarationList)
      .filter((l) => (l.flags & ts.NodeFlags.Const) !== 0)
      .flatMap((l) => [...l.declarations])
      .filter((d) => ts.isIdentifier(d.name) && names.has(d.name.text))
      .flatMap((d) => literalsIn(d.initializer));
  });
}

/** One `CL-EVAL` per eval script with an entry file. It covers the code
 * touchpoints its entry reaches (never one inside the entry itself) and the
 * prompts whose folder a string of the entry, or a `const` it imports, names. */
export function evalControls({
  touchpoints,
  graph,
  manifests,
  sources,
}: {
  touchpoints: readonly Target[];
  graph: Graph;
  manifests: readonly Manifest[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Control[] {
  return scriptEntries(manifests, EVAL_KEY).map(({ dir, key, entry }) => {
    const sf = sources.get(entry);
    const literals = [...literalsIn(sf), ...importedText(sf, sources)];
    const hit = touchpoints.filter((t) =>
      t.class === 'prompt'
        ? literals.some((l) => l.includes(path.posix.dirname(t.file)))
        : t.file !== entry && reaches({ graph, from: entry, to: t.file })
    );
    return {
      id: `CL-EVAL:${manifestFile(dir)}:${key}`,
      rung: 'CL-EVAL',
      file: manifestFile(dir),
      evidence: `"${key}" runs ${entry}`,
      attachedTo: hit.map((t) => t.id).sort(),
    };
  });
}

/** Entry files of eval and audit scripts: touchpoints there are judges. */
export function judgeFiles({ manifests }: { manifests: readonly Manifest[] }) {
  return [
    ...new Set(scriptEntries(manifests, JUDGE_KEY).map((e) => e.entry)),
  ].sort();
}

type Call = Pick<
  Touchpoint,
  'id' | 'file' | 'class' | 'line' | 'callee' | 'usesSchema'
>;

/** `CL-TYPE` per touchpoint: a schema key on structured output or an
 * embedding, or a `.parse`/`.safeParse` of the call's own result in the same
 * function body (not in a nested callback). */
export function typeControls({
  touchpoints,
  sources,
}: {
  touchpoints: readonly Call[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Control[] {
  return touchpoints.flatMap((t) => {
    const own = (evidence: string): Control[] => [
      {
        id: `CL-TYPE:${t.id}`,
        rung: 'CL-TYPE',
        file: t.file,
        evidence,
        attachedTo: [t.id],
      },
    ];
    if (['structured-output', 'embedding'].includes(t.class) && t.usesSchema)
      return own('schema key at the call');
    const sf = sources.get(t.file);
    const call = sf && callAt(sf, t);
    if (!sf || !call) return [];
    const fn = enclosingFunction(call);
    const scope = fn && 'body' in fn && fn.body ? fn.body : sf;
    const parse = parseOfResult({ scope, call });
    if (!parse || !ts.isPropertyAccessExpression(parse.expression)) return [];
    const how = parse.expression.name.text;
    return own(`${how} of the result at line ${lineOf(sf, parse)}`);
  });
}

export const CHECK_KEY = /^(validate|lint|check)/;

/** The text a script runs: its own, one alias level, and the `.sh` files it
 * calls (`shellTexts`, read by the caller). */
export function scriptText({
  manifests,
  dir,
  text,
  shellTexts,
}: {
  manifests: readonly Manifest[];
  dir: string;
  text: string;
  shellTexts: ReadonlyMap<string, string>;
}): string {
  const expanded = expandAlias({ manifests, dir, text });
  const shells = shellFiles({ dir, text: expanded });
  return [expanded, ...shells.map((f) => shellTexts.get(f) ?? '')].join('\n');
}

/** `CL-TYPE` for prompts: a `validate*`, `lint*` or `check*` script whose text
 * names the prompt's folder. Prompts are not imported, so the join is by path. */
export function promptTypeControls({
  touchpoints,
  manifests,
  shellTexts,
}: {
  touchpoints: readonly Target[];
  manifests: readonly Manifest[];
  shellTexts: ReadonlyMap<string, string>;
}): Control[] {
  const prompts = touchpoints.filter((t) => t.class === 'prompt');
  return manifests.flatMap(({ dir, scripts }) =>
    Object.keys(scripts)
      .filter((key) => CHECK_KEY.test(key))
      .sort()
      .flatMap((key) => {
        const text = scriptText({
          manifests,
          dir,
          text: scripts[key],
          shellTexts,
        });
        const hit = prompts.filter((p) =>
          text.includes(path.posix.dirname(p.file))
        );
        if (hit.length === 0) return [];
        const dirs = [
          ...new Set(hit.map((p) => path.posix.dirname(p.file))),
        ].sort();
        return [
          {
            id: `CL-TYPE:${manifestFile(dir)}:${key}`,
            rung: 'CL-TYPE',
            file: manifestFile(dir),
            evidence: `"${key}" checks ${dirs.join(', ')}`,
            attachedTo: hit.map((p) => p.id).sort(),
          },
        ];
      })
  );
}
