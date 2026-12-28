/**
 * What an eval or a test runs without an import that names it: the program that
 * it starts, the app that it asks by an address, a module whose name is built at
 * run time. One of such a form may cover any call. Syntax only, no file access.
 */
import ts from 'typescript';

import { oncePer, unwrap } from './ast';
import { bindingOf, literalText } from './classify-provider';
import { AGENT_CLIS } from './detect-other';
import { codeImportsOf, importTargets, resolveImport } from './import-graph';
import { type Manifest, programRun } from './package-scripts';
import { commandsIn, programOf, RUNS_NO_OTHER } from './shell-commands';
import { type Mocks, namedBy } from './test-mocks';
import { specifierOf } from './trace-client';

/** Packages that ask another program, and parts of Node that ask or load one.
 * `fetch` is read by its address. */
const ASKS =
  /^(?:axios|got|ky|undici|superagent|supertest|needle|ofetch|openapi-fetch|graphql-request|ws|socket\.io-client|puppeteer(?:-core)?|playwright(?:-core)?|@playwright\/test|@trpc\/client|hono\/client|@modelcontextprotocol\/sdk\/client(?:\/.*)?|(?:node:)?(?:https?|http2|net|vm|worker_threads))$/;
/** Loads any module: `const load = createRequire(…)`. */
const LOADS =
  /(?<!\brequire\s*=\s*)\bcreateRequire\(|\bimport\.meta\.glob\b|\brequire\.context\(/;
/** Kits that start an agent; AGENT_CLIS are its programs. */
const AGENT_KITS =
  /^(?:@anthropic-ai\/claude-(?:agent-sdk|code)|@openai\/codex-sdk)$/;
/** An address on this machine, but not that of the models of Ollama. */
const OWN_ADDRESS =
  /^(?=\w+:\/\/|[\w.]+:\d)(?:(?:https?|wss?):\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?!:11434)(?![\w.-])/;
const OTHER_ADDRESS = /^https?:\/\/[\w.-]+/;
const CHILD_PROCESS = /^(?:node:)?child_process$/;
const STARTS = /^(?:exec|execFile|spawn|fork)(?:Sync)?$/;
/** No address is put together from more parts. */
const MAX_PARTS = 10;

/** Whether a request surely goes to another host than the app's: by a whole
 * address, or one that a variable may only replace. */
function isElsewhere(e: ts.Expression | undefined, left = MAX_PARTS): boolean {
  if (!e || left === 0) return false;
  const x = unwrap(e);
  if (ts.isIdentifier(x))
    return isElsewhere(bindingOf(x) ?? undefined, left - 1);
  if (ts.isBinaryExpression(x))
    return isElsewhere(
      x.operatorToken.kind === ts.SyntaxKind.PlusToken ? x.left : x.right,
      left - 1
    );
  if (ts.isTemplateExpression(x) && x.head.text === '')
    return isElsewhere(x.templateSpans[0].expression, left - 1);
  const text = ts.isTemplateExpression(x) ? x.head.text : literalText(x);
  return text !== null && OTHER_ADDRESS.test(text) && !OWN_ADDRESS.test(text);
}

/** A value that is not written. */
const ANY = '$';

/** Whether `cp` in `cp.exec(…)` is the module that starts processes. */
const isStarter = (cp: ts.Expression) =>
  ts.isIdentifier(cp) &&
  CHILD_PROCESS.test(
    specifierOf(cp) ?? bindingOf(cp)?.getText().split(/['"]/)[1] ?? ''
  );

/** The call that starts a program by the name `id` (`spawn`, `cp.spawn`); null
 * when the name is given to something else, undefined when it means another
 * thing. */
function startOf(id: ts.Identifier): ts.CallExpression | null | undefined {
  const { parent } = id;
  if (ts.isImportSpecifier(parent) || ts.isBindingElement(parent))
    return parent.propertyName ? null : undefined;
  if (ts.isPropertyAssignment(parent) && parent.name === id) return undefined;
  const isMember = ts.isPropertyAccessExpression(parent) && parent.name === id;
  if (isMember && !isStarter(parent.expression)) return undefined;
  const callee = isMember ? parent : id;
  const call = callee.parent;
  return ts.isCallExpression(call) && call.expression === callee ? call : null;
}

/** The words of the commands that a call starts; null when they are not
 * written. */
function commandsOf(
  callee: string,
  { arguments: [program, list] }: ts.CallExpression
): (readonly string[])[] | null {
  const isNode = program?.getText() === 'process.execPath';
  const first = isNode ? 'node' : literalText(program);
  if (first === null) return null;
  if (callee.startsWith('fork')) return [['node', first]];
  if (/^exec(?:Sync)?$/.test(callee))
    return commandsIn({ text: first }).map((c) => c.words);
  if (!list || !ts.isArrayLiteralExpression(list))
    return list && !ts.isObjectLiteralExpression(list) ? null : [[first]];
  // `['a.mjs', input]`: what comes after the program is no part of its name.
  return [[first, ...list.elements.map((e) => literalText(e) ?? ANY)]];
}

/** The program that a command runs: a name, nothing, or null for one that has
 * no name here. */
function programIn(words: readonly string[]): string | undefined | null {
  if (words.some((w) => OWN_ADDRESS.test(w))) return null;
  if (RUNS_NO_OTHER.has(programOf(words[0]))) return undefined;
  const file = programRun(words)?.file;
  const isSure = file && !words.slice(0, words.indexOf(file)).includes(ANY);
  return isSure ? file : null;
}

interface Started {
  programs: string[];
  runsAgent: boolean;
}
/** The programs that a file starts, by their names, and whether it starts an
 * agent; null when it may run something that has no name here. */
const startedBy = oncePer((sf: ts.SourceFile): Started | null => {
  const used = codeImportsOf(sf);
  if (used.some((u) => ASKS.test(u)) || LOADS.test(sf.text)) return null;
  const starts = used.some((u) => CHILD_PROCESS.test(u));
  const programs: string[] = [];
  let runsAgent = used.some((u) => AGENT_KITS.test(u));
  /** Whether a part of the file runs something that has no name here. */
  const isOpen = (node: ts.Node): boolean => {
    const text = ts.isTemplateExpression(node)
      ? node.head.text
      : literalText(node);
    if (text !== null && OWN_ADDRESS.test(text)) return true;
    if (ts.isCallExpression(node)) {
      const { expression: callee, arguments: args } = node;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        callee.getText() === 'require';
      if (loads && literalText(args[0]) === null) return true;
      if (/(?:^|\.)fetch$/.test(callee.getText()) && !isElsewhere(args[0]))
        return true;
    }
    if (starts && ts.isIdentifier(node) && STARTS.test(node.text)) {
      const call = startOf(node);
      const commands = call && commandsOf(node.text, call);
      if (commands === null) return true;
      for (const words of commands ?? []) {
        const cli = programOf(words[0]);
        if (Object.hasOwn(AGENT_CLIS, cli)) {
          // Ollama runs a model, and reads no file.
          runsAgent ||= cli !== 'ollama';
          continue;
        }
        const program = programIn(words);
        if (program === null) return true;
        if (program) programs.push(program);
      }
    }
    return ts.forEachChild(node, isOpen) ?? false;
  };
  return isOpen(sf) ? null : { programs, runsAgent };
});

/** Whether a file may run something that has no name in it. */
export const runsUnnamed = (sf: ts.SourceFile) => startedBy(sf) === null;

/** What evals run. */
export interface Reach {
  /** Null when they may run any file. */
  files: readonly string[] | null;
  /** An agent works by the prompts of the repository, and names none. */
  runsAgent?: boolean;
}

/** What the files of evals run: themselves, and what they or their imports
 * start or name. */
export function reachIn({
  sources = new Map(),
  manifests,
  mocks,
}: {
  manifests: readonly Manifest[];
  sources?: ReadonlyMap<string, ts.SourceFile>;
  mocks?: ReadonlyMap<string, Mocks>;
}): (files: readonly string[]) => Reach {
  const fileAt = (from: string, specifier: string) =>
    resolveImport({ from, specifier, files: sources });
  const targets = importTargets({ sources, manifests });
  const read = (from: string) => {
    const sf = sources.get(from);
    const started = sf && startedBy(sf);
    if (!started) return { isOpen: started === null, own: [], next: [] };
    const programs = started.programs.map(
      (name) => fileAt('', `./${name}`) ?? fileAt(from, `./${name}`)
    );
    const isLeft = (file: string) => !mocks?.get(from)?.all.has(file);
    const own = [...programs, ...namedBy(sf, sources)]
      .flatMap((f) => f ?? [])
      .filter(isLeft);
    const imports = codeImportsOf(sf)
      .flatMap((s) => targets(from, s))
      .filter(isLeft);
    return {
      isOpen: programs.includes(null),
      runsAgent: started.runsAgent,
      own,
      next: [...own, ...imports],
    };
  };
  // Many evals lead to the same files.
  const known = new Map<string, ReturnType<typeof read>>();
  return (files) => {
    const own = new Set(files);
    const seen = new Set(files);
    let runsAgent = false;
    // The set grows while it is read.
    for (const file of seen) {
      const found = known.get(file) ?? read(file);
      known.set(file, found);
      if (found.isOpen) return { files: null };
      runsAgent ||= found.runsAgent ?? false;
      for (const f of found.own) own.add(f);
      for (const f of found.next) seen.add(f);
    }
    return { files: [...own], runsAgent };
  };
}
