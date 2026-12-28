/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import ts from 'typescript';

import { callsOf, importsOf, lineOf, pathsIn, unwrap } from './ast';
import { declarationOf } from './classify-provider';
import { callAt } from './detect-direct-calls';
import {
  enclosingFunction,
  formatParseOfResult,
  parseOfResult,
} from './detect-safeguards';
import { reaches, resolveImport } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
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

/** The strings in the top-level `const`s that `sf` imports by name from
 * another scanned file, also inside a list or an object. */
function importedText(
  sf: ts.SourceFile,
  sources: ReadonlyMap<string, ts.SourceFile>
): string[] {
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
      .flatMap((d) => (d.initializer ? pathsIn(d.initializer) : []));
  });
}

/** Every path a file names, itself or through a `const` it imports. */
export const namesIn = (
  sf: ts.SourceFile | undefined,
  sources: ReadonlyMap<string, ts.SourceFile>
) => (sf ? [...pathsIn(sf), ...importedText(sf, sources)] : []);

/** The eval scripts with the strings their entry file has or imports. */
function evalEntries({
  manifests,
  sources,
}: {
  manifests: readonly Manifest[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}) {
  return scriptEntries(manifests, EVAL_KEY).map((e) => {
    return { ...e, literals: namesIn(sources.get(e.entry), sources) };
  });
}

/** What the strings of an eval name: this prompt (its folder, and a path part
 * equal to its file name), only its folder, or neither. A path to one prompt
 * says nothing about the others in the folder. */
export function namedIn(
  literals: readonly string[],
  file: string
): 'prompt' | 'folder' | null {
  const dir = path.posix.dirname(file);
  const name = path.posix.basename(file, '.md');
  const hasName = (l: string) =>
    l
      .replace(dir, '')
      .split(/[/\\]/)
      .some((part) => part === name || part === `${name}.md`);
  const own = literals.some((l) => l.includes(dir) && hasName(l));
  const isOneFile = (l: string) => l.endsWith('.md') && !/[*\s]/.test(l);
  const folder = literals.some((l) => l.includes(dir) && !isOneFile(l));
  if (own || (folder && literals.some(hasName))) return 'prompt';
  return folder ? 'folder' : null;
}

/** One `CL-EVAL` per eval script with an entry file. It covers the code
 * touchpoints its entry reaches (never one inside the entry itself) and the
 * prompts its strings name. */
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
  const entries = evalEntries({ manifests, sources });
  return entries.map(({ dir, key, entry, literals }) => {
    const hit = touchpoints.filter((t) =>
      t.class === 'prompt'
        ? namedIn(literals, t.file) === 'prompt'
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

/** `CL-EVAL` is unknown for a prompt when an eval names only its folder: it may
 * run every prompt there, or read one. */
export function evalNotes({
  touchpoints,
  ...input
}: {
  touchpoints: readonly Target[];
  manifests: readonly Manifest[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Note[] {
  const entries = evalEntries(input);
  return touchpoints
    .filter((t) => t.class === 'prompt')
    .flatMap((t) =>
      unknownNote({
        touchpointId: t.id,
        rung: 'CL-EVAL',
        evidence: entries
          .filter((e) => namedIn(e.literals, t.file) === 'folder')
          .map((e) => e.entry),
      })
    );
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

const RUN_SYNC = new Set(['spawnSync', 'execFileSync', 'execSync']);

/** The calls that run an agent command and give its output back: those in the
 * same function that get its array, or the `const` that holds it. */
function agentRuns(sf: ts.SourceFile, t: Call): ts.CallExpression[] {
  const find = (n: ts.Node): ts.ArrayLiteralExpression | undefined =>
    ts.isArrayLiteralExpression(n) &&
    lineOf(sf, n) === t.line &&
    n.elements[0] &&
    ts.isStringLiteralLike(n.elements[0]) &&
    n.elements[0].text === t.callee
      ? n
      : ts.forEachChild(n, find);
  const array = find(sf);
  if (!array) return [];
  let held: ts.Node = array;
  while (ts.isExpression(held)) held = held.parent;
  const isArray = (n: ts.Node): boolean =>
    n === array ||
    (ts.isIdentifier(n) &&
      ts.isVariableDeclaration(held) &&
      held.initializer !== undefined &&
      unwrap(held.initializer) === array &&
      declarationOf(n) === held);
  const hasArray = (n: ts.Node): boolean =>
    isArray(n) || (ts.forEachChild(n, hasArray) ?? false);
  return callsOf(sf)
    .filter(
      (c) =>
        RUN_SYNC.has(c.callee) &&
        enclosingFunction(c.node) === enclosingFunction(array) &&
        c.node.arguments.some(hasArray)
    )
    .map((c) => c.node);
}

/** The calls whose result a touchpoint gives. */
function resultCalls(sf: ts.SourceFile, t: Call): ts.CallExpression[] {
  if (t.class === 'agent-cli') return agentRuns(sf, t);
  const call = callAt(sf, t);
  return call ? [call] : [];
}

/** The body of the function around a call, or the whole file. */
function scopeOf(sf: ts.SourceFile, call: ts.CallExpression): ts.Node {
  const fn = enclosingFunction(call);
  return fn && 'body' in fn && fn.body ? fn.body : sf;
}

/** `CL-TYPE` is unknown for an agent command that no call here runs (its output
 * is read somewhere else, or through events), and for generated text that is
 * not parsed here: it may never be used as data. */
export function typeNotes({
  touchpoints,
  sources,
}: {
  touchpoints: readonly Call[];
  sources: ReadonlyMap<string, ts.SourceFile>;
}): Note[] {
  return touchpoints.flatMap((t) => {
    const sf = sources.get(t.file);
    if (!sf) return [];
    const calls = resultCalls(sf, t);
    const isParsedHere = calls.some((call) => {
      const at = { scope: scopeOf(sf, call), call };
      return parseOfResult(at) ?? formatParseOfResult(at);
    });
    const isOpen =
      t.class === 'agent-cli'
        ? calls.length === 0
        : t.class === 'text-generation' && calls.length > 0 && !isParsedHere;
    if (!isOpen) return [];
    const evidence = [`${t.file}:${t.line}`];
    return unknownNote({ touchpointId: t.id, rung: 'CL-TYPE', evidence });
  });
}

/** `CL-TYPE` per touchpoint: a schema key on structured output or an
 * embedding, or a `.parse`/`.safeParse` of the call's own result in the same
 * function body (not in a nested callback). An agent command needs one for
 * every call that runs it. */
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
    if (!sf) return [];
    const parses = resultCalls(sf, t).map((call) =>
      parseOfResult({ scope: scopeOf(sf, call), call })
    );
    const [parse] = parses;
    if (!parse || parses.includes(null)) return [];
    if (!ts.isPropertyAccessExpression(parse.expression)) return [];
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
