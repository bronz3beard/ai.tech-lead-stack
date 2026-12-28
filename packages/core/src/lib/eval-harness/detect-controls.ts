/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import ts from 'typescript';

import { callsOf, enclosingFunction, lineOf, unwrap } from './ast';
import { declarationOf } from './classify-provider';
import { nameOf } from './checks';
import { callAt } from './detect-direct-calls';
import { agentCommandsOf } from './detect-other';
import { reaches } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import {
  entryFile,
  expandAlias,
  type Manifest,
  scriptParts,
  wordsOf,
} from './package-scripts';
import { namedIn, namesIn, placeOf } from './prompt-names';
import { optionAt, valueOf } from './options';
import { useOfResult } from './result-uses';
import { takesAll } from './schemas';
import type { Sources } from './trace-client';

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

export const manifestFile = (dir: string) =>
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

/** The calls that run an agent command and give its output back: the call that
 * gets its name, or those in the same function that get its array, or the
 * `const` that holds it. */
function agentRuns(sf: ts.SourceFile, t: Call): ts.CallExpression[] {
  const array = agentCommandsOf(sf).find(
    (c) => c.cli === t.callee && lineOf(sf, c.node) === t.line
  )?.node;
  if (!array || ts.isTaggedTemplateExpression(array)) return [];
  if (ts.isCallExpression(array)) {
    const { expression: e } = array;
    const name = ts.isPropertyAccessExpression(e) ? e.name : e;
    // These give the process, not what it wrote.
    const isProcess =
      /^(?:spawn|fork)$/.test(name.getText()) &&
      !ts.isAwaitExpression(array.parent);
    return isProcess ? [] : [array];
  }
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

/** What is done with each result of a touchpoint. */
const usesOf = (sf: ts.SourceFile, t: Call, sources: Sources) =>
  resultCalls(sf, t).map((call) => {
    const isData =
      t.class === 'structured-output' &&
      !t.usesSchema &&
      /^(?:generate|stream)(?:Object|Text)$/.test(t.callee);
    return useOfResult({ call, sources, isData });
  });

/** Whether the schema at the call takes every value: `schema: z.any()`. */
function takesAny(
  sf: ts.SourceFile,
  t: Call,
  sources: ReadonlyMap<string, ts.SourceFile>
): boolean {
  const options = callAt(sf, t)?.arguments[0];
  const output =
    optionAt(options, 'output') ?? optionAt(options, 'experimental_output');
  // `Output.object({ schema })`
  const made = output && valueOf(output);
  const at = made && ts.isCallExpression(made) ? made.arguments[0] : options;
  const e = optionAt(at, 'schema');
  return !!e && takesAll({ e, sources });
}

/** `CL-TYPE` is unknown for data that is used where a check may not have passed;
 * for an agent command that no call here runs (its output is read somewhere
 * else, or through events), and for generated text or agent output that is not
 * parsed here: it may never be used as data. */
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
    const uses = usesOf(sf, t, sources).map((u) => u.use);
    const isAgent = t.class === 'agent-cli';
    const isText = isAgent || /^(?:text-generation|tool-use)$/.test(t.class);
    const isUnknown =
      (t.usesSchema && takesAny(sf, t, sources)) ||
      uses.includes('unsure') ||
      (isText && uses.includes('open')) ||
      (isAgent && uses.length === 0);
    if (!isUnknown || uses.includes('read')) return [];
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
    const sf = sources.get(t.file);
    if (['structured-output', 'embedding'].includes(t.class) && t.usesSchema)
      return sf && takesAny(sf, t, sources)
        ? []
        : own('schema key at the call');
    if (!sf) return [];
    const uses = usesOf(sf, t, sources);
    const parse = uses[0]?.check;
    if (!parse || uses.some((u) => u.use !== 'checked')) return [];
    return own(
      `${nameOf(parse.expression)} of the result at line ${lineOf(sf, parse)}`
    );
  });
}

export const CHECK_KEY = /^(validate|lint|check)/;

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
        const text = scripts[key];
        const words = scriptParts({ manifests, dir, text, shellTexts })
          .filter((part) => !part.isGuess)
          .flatMap((part) => wordsOf(part.text));
        const hit = prompts.filter((p) => namedIn(words, p.file) !== null);
        if (hit.length === 0) return [];
        const dirs = [...new Set(hit.map((p) => placeOf(p.file).dir))].sort();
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
