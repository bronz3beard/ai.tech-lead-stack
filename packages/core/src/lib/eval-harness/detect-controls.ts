/** Controls joined to touchpoints by relative imports (plan E2b): tests, eval
 * scripts, judge files. Pure: callers pass the import graph and manifests. */
import ts from 'typescript';

import { agentCommandsOf } from './agent-commands';
import { callsOf, enclosingFunction, lineOf, unwrap } from './ast';
import { declarationOf } from './classify-provider';
import { nameOf } from './checks';
import { callAt } from './detect-direct-calls';
import { overNothing } from './empty-cases';
import type { EvalDoubt, EvalRun } from './eval-runs';
import { reachedFrom } from './import-graph';
import type { Touchpoint } from './inventory-schema';
import { type Note, unknownNote } from './note';
import { type Manifest, scriptParts, wordsOf } from './package-scripts';
import { namedIn, namesIn, placeOf } from './prompt-names';
import { optionAt, valueOf } from './options';
import { useOfResult } from './result-uses';
import { mayBeLoose, mayTakeAll } from './schemas';
import { hasTest } from './test-files';
import { Mocks } from './test-mocks';
import { Sources } from './trace-client';
import { type Place, replacesModel, surelyRuns } from './way-to-call';

export interface Control {
  id: string;
  rung: string;
  /** The file that holds the control (test, manifest, hook, workflow). */
  file: string | null;
  evidence: string;
  /** Touchpoint ids, sorted; empty when the control joins none. */
  attachedTo: string[];
}

type Target = Pick<Touchpoint, 'id' | 'class'> & Place;
type Graph = ReadonlyMap<string, readonly string[]>;

export const manifestFile = (dir: string) =>
  dir ? `${dir}/package.json` : 'package.json';
const codeTargets = (ts: readonly Target[]) =>
  ts.filter((t) => t.class !== 'prompt');

/** What goes over a list with nothing in it. */
type Idle = ReturnType<typeof overNothing>;
const hasIdle = (idle: Idle | undefined, sf: ts.SourceFile | undefined) =>
  !!sf && !!idle?.hasIdle(sf);

/** One `CL-TEST` per test file that has a test and surely runs something on the
 * way to at least one touchpoint, by files that it does not mock. One that is
 * not parsed is given only with its tests, and `proves` says what it does for a
 * call. */
export function testControls({
  touchpoints,
  graph,
  tests,
  sources,
  mocks,
  proves = () => () => true,
  idle,
}: {
  touchpoints: readonly Target[];
  graph: Graph;
  tests: readonly string[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  mocks: ReadonlyMap<string, Mocks>;
  proves?: (test: string) => (t: Target) => boolean;
  idle?: Idle;
}): Control[] {
  const runs = (test: string) => {
    const sf = sources.get(test);
    return !sf || hasTest(sf);
  };
  const runsOf = surelyRuns({ graph, sources, isIdle: idle?.isIdle });
  return tests
    .filter(runs)
    .sort()
    .flatMap((test) => {
      const leadsTo = runsOf({ from: test, mocks: mocks.get(test) });
      const hit = codeTargets(touchpoints).filter(leadsTo).filter(proves(test));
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

/** Whether another one than the model may answer the eval in a file. */
const isFaked = (file: string, mocks?: ReadonlyMap<string, Mocks>) => {
  const own = mocks?.get(file);
  return !!own && replacesModel(own);
};

/** One `CL-EVAL` per eval script that runs a file. It covers the code
 * touchpoints that the file surely leads to (never one inside the file itself)
 * and the prompts that its strings, or those it imports, name. */
export function evalControls({
  touchpoints,
  graph,
  evals,
  sources,
  mocks,
  idle,
  judges = () => true,
}: {
  touchpoints: readonly Target[];
  graph: Graph;
  evals: readonly EvalRun[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  /** What the evals of a test runner mock. */
  mocks?: ReadonlyMap<string, Mocks>;
  idle?: Idle;
  /** Whether something may judge the answers that a file gets. */
  judges?: (file: string) => boolean;
}): Control[] {
  const found = evals.filter(({ entries }) => entries.length > 0);
  const runsOf = surelyRuns({ graph, sources, isIdle: idle?.isIdle });
  return found.map(({ dir, key, entries }) => {
    const proofs = entries.filter(judges);
    const names = proofs
      .filter((e) => !hasIdle(idle, sources.get(e)) && !isFaked(e, mocks))
      .map((e) => namesIn(sources.get(e), sources));
    const ways = proofs.map((from) =>
      runsOf({ from, mocks: mocks?.get(from), isMeasured: true })
    );
    const hit = touchpoints.filter((t) =>
      t.class === 'prompt'
        ? names.some((texts) => namedIn(texts, t.file) === 'prompt')
        : ways.some((leadsTo) => leadsTo(t))
    );
    return {
      id: `CL-EVAL:${manifestFile(dir)}:${key}`,
      rung: 'CL-EVAL',
      file: manifestFile(dir),
      evidence: `"${key}" runs ${entries.join(', ')}`,
      attachedTo: hit.map((t) => t.id).sort(),
    };
  });
}

/** `CL-EVAL` is unknown for a touchpoint that a doubtful eval may cover: its
 * files may lead there by an import that the graph does not follow, or, for a
 * prompt, name it; and for a prompt when a sure one names only its folder, goes
 * over cases that are not there, replaces the model, or only shows the
 * answers. */
export function evalNotes({
  touchpoints,
  evals,
  doubts,
  sources,
  mocks,
  users,
  idle,
  judges = () => true,
}: {
  touchpoints: readonly Target[];
  evals: readonly EvalRun[];
  doubts: readonly EvalDoubt[];
  sources: ReadonlyMap<string, ts.SourceFile>;
  mocks?: ReadonlyMap<string, Mocks>;
  /** Each file → the files that may import it. */
  users: Graph;
  idle?: Idle;
  judges?: (file: string) => boolean;
}): Note[] {
  const reasons = new Map(
    evals
      .flatMap((run) => run.entries)
      .map((file) => {
        if (isFaked(file, mocks)) return [file, 'its model is faked'];
        if (hasIdle(idle, sources.get(file)))
          return [file, 'it has no cases, or their file was not found'];
        return [file, judges(file) ? '' : 'it only shows or keeps its answers'];
      })
  );
  const withReason = (evidence: string) => {
    const reason = reasons.get(evidence);
    return reason ? `${evidence}: ${reason}` : evidence;
  };
  const names = new Map(
    [...new Set(doubts.flatMap((d) => d.files ?? []))].map((file) => [
      file,
      namesIn(sources.get(file), sources),
    ])
  );
  return touchpoints.flatMap((t) => {
    const from = [t.file];
    const leadHere = reachedFrom({ graph: users, from });
    /** Whether the file still leads here without what it mocks. */
    const leads = (file: string) => {
      if (!leadHere.has(file)) return false;
      const without = [...(mocks?.get(file)?.all ?? [])];
      return (
        !without.some((f) => leadHere.has(f)) ||
        (!without.includes(t.file) &&
          reachedFrom({ graph: users, from, without }).has(file))
      );
    };
    const mayCover = (file: string) => {
      const isSure = reasons.has(file);
      if (t.class !== 'prompt')
        return leads(file) && !(isSure && file === t.file);
      const named = namedIn(names.get(file)!, t.file);
      return (
        named === 'folder' ||
        (named === 'prompt' && (!isSure || !!reasons.get(file)))
      );
    };
    return unknownNote({
      touchpointId: t.id,
      rung: 'CL-EVAL',
      evidence: doubts
        .filter(
          ({ files, runsAgent }) =>
            files === null ||
            (runsAgent && t.class === 'prompt') ||
            files.some(mayCover)
        )
        .map((d) => withReason(d.evidence)),
    });
  });
}

type Call = Pick<
  Touchpoint,
  'id' | 'file' | 'class' | 'line' | 'callee' | 'usesSchema'
>;

const RUN_SYNC = new Set(['spawnSync', 'execFileSync', 'execSync']);

/** The calls that run an agent command and give its output back: the call that
 * gets its name, or those in the same function that get its array, or the
 * `const` that holds it. */
function agentRuns(
  sf: ts.SourceFile,
  t: Call,
  sources: Sources
): ts.CallExpression[] {
  const array = agentCommandsOf(sf, sources).find(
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
function resultCalls(
  sf: ts.SourceFile,
  t: Call,
  sources: Sources
): ts.CallExpression[] {
  if (t.class === 'agent-cli') return agentRuns(sf, t, sources);
  const call = callAt(sf, t);
  return call ? [call] : [];
}

/** Whether the schema at the call may let every value pass: `schema: z.any()`, or
 * a format of OpenAI that is not strict. */
function takesAny(sf: ts.SourceFile, t: Call, sources: Sources): boolean {
  if (!t.usesSchema) return false;
  const options = callAt(sf, t)?.arguments[0];
  const format =
    optionAt(options, 'response_format') ?? optionAt(options, 'text.format');
  if (format) return mayBeLoose({ e: format, sources });
  const output =
    optionAt(options, 'output') ?? optionAt(options, 'experimental_output');
  // `Output.object({ schema })`
  const made = output && valueOf(output);
  const at = made && ts.isCallExpression(made) ? made.arguments[0] : options;
  // `Output.array({ element })`
  const e = optionAt(at, 'schema') ?? optionAt(at, 'element');
  return !!e && mayTakeAll({ e, sources });
}

/** What is done with each result of a touchpoint. */
const usesOf = (sf: ts.SourceFile, t: Call, sources: Sources) =>
  resultCalls(sf, t, sources).map((call) => {
    const isData =
      t.class === 'structured-output' &&
      (!t.usesSchema || takesAny(sf, t, sources)) &&
      /^(?:generate|stream)(?:Object|Text)$/.test(t.callee);
    return useOfResult({ call, sources, isData });
  });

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
      uses.includes('unsure') ||
      (isText && uses.includes('open')) ||
      (isAgent && uses.length === 0);
    const isRead = uses.includes('read');
    if (!takesAny(sf, t, sources) && (!isUnknown || isRead)) return [];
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
    const isShaped =
      ['structured-output', 'embedding'].includes(t.class) && t.usesSchema;
    if (isShaped && !(sf && takesAny(sf, t, sources)))
      return own('schema key at the call');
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
