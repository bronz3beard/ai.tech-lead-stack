/**
 * Calls through `openai`, `@anthropic-ai/sdk`, `@google/genai` and `ollama` in
 * a parsed file, from the call forms in `stack/ai-rules.ts`: the whole member
 * chain back to a client that can be traced. A call of a known form on a
 * client that cannot be traced is returned apart, to be named.
 */
import ts from 'typescript';

import {
  PARSED_SDKS,
  type ParsedSdk,
  type SdkCallForms,
} from '../stack/ai-rules';
import { callsByLine, callsOf, importsOf, oncePer, unwrap } from './ast';
import { bindingOf, literalText, written } from './classify-provider';
import type { SdkCall } from './detect-sdk-calls';
import { resolveImport } from './import-graph';
import { givenClient } from './given-clients';
import type { Provider, Touchpoint } from './inventory-schema';
import { findOption, optionAt, valueOf } from './options';
import { modelIdText } from './source-text';
import {
  type Client,
  clientOf,
  clientProvider,
  importBehind,
  importedAs,
  originOf,
  passedOn,
  sdkOf,
  type Sources,
} from './trace-client';

export interface DirectCall extends Omit<SdkCall, 'id'> {
  provider: Provider;
  modelId: string | null;
  options: SdkCallForms;
  /** The client has an address, and the code does not tell which. */
  isUnreadAddress: boolean;
  /** The package, and the file that builds the client. */
  package: string;
  clientFile: string;
}

interface Form {
  sdk: ParsedSdk;
  /** Null for a call that is only named. */
  options: SdkCallForms | null;
  parts: string[];
}
const FORMS: Form[] = PARSED_SDKS.flatMap((sdk) => [
  ...sdk.forms.flatMap((options) =>
    options.calls.map((call) => ({ sdk, options, parts: call.split('.') }))
  ),
  ...(sdk.others ?? []).map((call) => ({
    sdk,
    options: null,
    parts: call.split('.'),
  })),
]).sort((a, b) => b.parts.length - a.parts.length);

const endsWith = (names: readonly string[], parts: readonly string[]) =>
  parts.every((p, i) => names[names.length - parts.length + i] === p);

/** The members a call goes through, also those held in a `const`
 * (`const c = client.chat.completions; c.create()`, `const f = c.create.bind(c)`),
 * each with the object it is taken from. */
function chainOf(
  e: ts.Expression,
  steps = 5
): { name: string; of: ts.Expression }[] {
  const x = unwrap(e);
  if (ts.isPropertyAccessExpression(x))
    return [
      ...chainOf(x.expression, steps),
      { name: x.name.text, of: x.expression },
    ];
  const init = ts.isIdentifier(x) && steps > 0 ? bindingOf(x) : null;
  if (!init) return [];
  const held = unwrap(init);
  const from =
    ts.isCallExpression(held) &&
    ts.isPropertyAccessExpression(held.expression) &&
    held.expression.name.text === 'bind'
      ? held.expression.expression
      : held;
  return ts.isPropertyAccessExpression(unwrap(from))
    ? chainOf(from, steps - 1)
    : [];
}

/** The call a touchpoint stands for, by its line and callee. */
export function callAt(
  sf: ts.SourceFile,
  { line, callee }: { line: number; callee: string }
): ts.CallExpression | undefined {
  const calls = callsByLine(sf).get(line);
  // `responses.create`: the end of a member chain.
  const parts = callee.split('.');
  const found =
    calls?.find((c) => c.callee === callee) ??
    calls?.find(({ node }) =>
      endsWith(
        chainOf(node.expression).map((m) => m.name),
        parts
      )
    );
  return found?.node;
}

const MEDIA = new Set(['text', 'image', 'audio', 'video']);
/** What an output option asks for: plain text or media, JSON of any shape, a
 * schema, or something the script cannot read. */
export type Shape = 'none' | 'json' | 'schema' | 'unread';

/** A choice between two: what both ask for, else the weaker of two shapes. */
function either(a: Shape, b: Shape): Shape {
  if (a === b) return a;
  const shapes = [a, b];
  return shapes.includes('unread') || shapes.includes('none')
    ? 'unread'
    : 'json';
}

/** SDK and schema-library helpers that always give a schema. */
const SCHEMA_HELPERS = new Set([
  'zodResponseFormat',
  'zodTextFormat',
  'zodOutputFormat',
  'betaZodOutputFormat',
  'jsonSchemaOutputFormat',
  'betaJSONSchemaOutputFormat',
  'zodToJsonSchema',
  'toJSONSchema',
  'jsonSchema',
]);

/** The shape an option gives: JSON of any shape when it is not there. */
export function shapedBy(e: ts.Expression | undefined, key: string): Shape {
  const { value, seen } = findOption(e, key);
  if (value) return 'schema';
  return seen ? 'json' : 'unread';
}

/** The helpers of the AI SDK's `Output` that fix a shape, and the option that
 * holds it. */
const SHAPED_BY = new Map([
  ['object', 'schema'],
  ['array', 'element'],
  ['choice', 'options'],
]);

/** `Output.object({ schema })` and the like, also as `ai.Output`; `null` for
 * another call. */
function helperShape({ expression: f, arguments: [arg] }: ts.CallExpression) {
  if (!ts.isPropertyAccessExpression(f)) return null;
  if (!/^(?:\w+\.)?Output$/.test(f.expression.getText())) return null;
  const key = SHAPED_BY.get(f.name.text);
  if (key) return shapedBy(arg, key);
  if (f.name.text === 'json') return 'json';
  return f.name.text === 'text' ? 'none' : 'unread';
}

/** `left`: how many values are still read, so that a `const` that names itself
 * ends. */
export function shapeOf(
  e: ts.Expression,
  isSchema: boolean,
  budget = { left: 200 }
): Shape {
  if (budget.left-- <= 0) return 'unread';
  const x = valueOf(e);
  const literal = literalText(x);
  if (literal !== null) return literal === 'json' ? 'json' : 'none';
  if (ts.isArrayLiteralExpression(x)) {
    const all = x.elements.map((i) => shapeOf(i, isSchema, budget));
    return (
      (['schema', 'unread', 'json'] as const).find((s) => all.includes(s)) ??
      'none'
    );
  }
  if (ts.isConditionalExpression(x))
    return either(
      shapeOf(x.whenTrue, isSchema, budget),
      shapeOf(x.whenFalse, isSchema, budget)
    );
  if (x.kind === ts.SyntaxKind.NullKeyword) return 'none';
  if (ts.isIdentifier(x)) {
    if (x.text === 'undefined') return 'none';
    // An import is always given; a parameter or a `let` may hold nothing.
    return isSchema && bindingOf(x) === undefined ? 'schema' : 'unread';
  }
  if (ts.isCallExpression(x)) {
    const helper = helperShape(x);
    if (helper) return helper;
    const f = x.expression;
    const name = ts.isPropertyAccessExpression(f) ? f.name : f;
    // Any other function may give nothing, or JSON of any shape.
    return ts.isIdentifier(name) && SCHEMA_HELPERS.has(name.text)
      ? 'schema'
      : 'unread';
  }
  if (ts.isPropertyAccessExpression(x)) {
    const { value, seen } = findOption(x.expression, x.name.text);
    if (value && seen) return shapeOf(value, isSchema, budget);
    const root = unwrap(x.expression);
    // `schemas.answer` of an import is given; `opts.schema` may not be.
    return isSchema && ts.isIdentifier(root) && bindingOf(root) === undefined
      ? 'schema'
      : 'unread';
  }
  if (!ts.isObjectLiteralExpression(x)) return 'unread';
  const own = ['schema', 'json_schema', 'properties'];
  if (isSchema || own.some((k) => optionAt(x, k))) return 'schema';
  const type = findOption(x, 'type');
  const text = type.value ? literalText(valueOf(type.value)) : null;
  if (text === null || !type.seen) return 'unread';
  if (text === 'json_object') return 'json';
  return MEDIA.has(text) ? 'none' : 'schema';
}

/** The shape the options of a call ask for. */
function outputOf(options: SdkCallForms, from: ts.Expression | undefined) {
  const all = (options.output ?? []).map((path): Shape => {
    const { value, seen } = findOption(from, path);
    if (!seen) return 'unread';
    return value ? shapeOf(value, /schema$/i.test(path)) : 'none';
  });
  return (
    (['schema', 'unread', 'json'] as const).find((s) => all.includes(s)) ??
    'none'
  );
}

/** The class and flags of a call. `config` holds its options, `session` those
 * of the call that opened its chat. */
function factsOf({
  options,
  callee,
  own,
  session,
  sources,
}: {
  options: SdkCallForms;
  callee: string;
  own: ts.Expression | undefined;
  session: ts.Expression | undefined;
  sources: Sources;
}): Pick<
  DirectCall,
  'class' | 'usesTools' | 'usesSchema' | 'hasOutputCap' | 'modelId'
> {
  // A chat message's own `config` replaces the chat's; nothing is merged.
  const from = session && !optionAt(own, 'config') ? session : own;
  const has = (path: string) => optionAt(from, path) !== undefined;
  const output = outputOf(options, from);
  const given = (options.output ?? []).some(has);
  const usesTools =
    /\.(?:runTools|toolRunner)$/.test(callee) ||
    (options.tools !== undefined && has(options.tools));
  // `….parse` checks an answer only against a format that it is given.
  const usesSchema = output === 'schema';
  return {
    class: options.embedding
      ? 'embedding'
      : usesTools
        ? 'tool-use'
        : usesSchema || output === 'json' || (output === 'unread' && given)
          ? 'structured-output'
          : 'text-generation',
    usesTools,
    usesSchema,
    hasOutputCap: (options.cap ?? []).some(has),
    modelId: modelIdText(
      literalText(
        written(optionAt(session ?? own, 'model'), (id) =>
          importedAs({ id, sources })
        )
      )
    ),
  };
}

/** The SDK packages a file imports, by value (`used`) or in any way. */
export const sdkImports = oncePer((sf: ts.SourceFile) => {
  const required = callsOf(sf).flatMap(({ node, callee, receiver }) => {
    const text = literalText(node.arguments[0]);
    return callee === 'require' && !receiver && text ? [text] : [];
  });
  const packages = (specifiers: string[]) =>
    new Set(specifiers.flatMap((s) => sdkOf(s)?.package ?? []));
  const refs = importsOf(sf);
  const values = refs.filter((r) => !r.typeOnly).map((r) => r.specifier);
  return {
    used: packages([...values, ...required]),
    any: packages([...refs.map((r) => r.specifier), ...required]),
  };
});

type Match = { client: Client; session?: ts.CallExpression };

/** The client behind a call, when it is one of `sdk`. */
function match({
  base,
  sdk,
  session,
  sf,
  sources,
}: {
  base: ts.Expression;
  sdk: ParsedSdk;
  session?: string;
  sf: ts.SourceFile;
  sources: Sources;
}): Match | 'other' | null {
  const origin = originOf({ node: base, sf, sources, hops: 1 });
  if (!session) {
    const client =
      clientOf({ origin, file: sf.fileName, sources }) ??
      givenClient(base, sources);
    if (!client || client === 'other') return client;
    return client.sdk === sdk ? { client } : 'other';
  }
  if (!origin || !('node' in origin) || !ts.isCallExpression(origin.node))
    return null;
  const opened = origin.node;
  const parts = session.split('.');
  const chain = chainOf(opened.expression);
  const first = chain.at(-parts.length);
  if (
    !first ||
    !endsWith(
      chain.map((c) => c.name),
      parts
    )
  )
    return null;
  const found = match({ base: first.of, sdk, sf: origin.sf, sources });
  return found && found !== 'other' ? { ...found, session: opened } : found;
}

/** Whether a file uses the package, itself or through the files whose names it
 * passes on. */
function givesClient({
  file,
  pkg,
  sources,
  seen = new Set(),
}: {
  file: string | null;
  pkg: string;
  sources: Sources;
  seen?: Set<string>;
}): boolean {
  const sf = file ? sources.get(file) : undefined;
  if (!sf || seen.has(sf.fileName)) return false;
  seen.add(sf.fileName);
  return (
    sdkImports(sf).used.has(pkg) ||
    passedOn(sf).some((specifier) =>
      givesClient({
        file: resolveImport({ from: sf.fileName, specifier, files: sources }),
        pkg,
        sources,
        seen,
      })
    )
  );
}

export interface DirectCalls {
  calls: DirectCall[];
  /** Known calls on a client that cannot be traced. */
  untraced: string[];
  /** Calls of a known client that reach a model but are not read. */
  others: string[];
}

export function detectDirectCalls({
  sf,
  sources,
  used,
}: {
  sf: ts.SourceFile;
  sources: Sources;
  /** The SDK packages used anywhere in the repository. */
  used: ReadonlySet<string>;
}): DirectCalls {
  const imports = sdkImports(sf);
  const calls: DirectCall[] = [];
  const untraced = new Set<string>();
  const others = new Set<string>();
  if (used.size === 0 && imports.any.size === 0)
    return { calls, untraced: [], others: [] };
  for (const { node, line } of callsOf(sf)) {
    const chain = chainOf(node.expression);
    if (chain.length === 0) continue;
    const names = chain.map((c) => c.name);
    const root = unwrap(chain[0].of);
    const all = ts.isIdentifier(root) ? [root.text, ...names] : names;
    let known = false;
    const lost: string[] = [];
    for (const { sdk, options, parts } of FORMS) {
      // `const { completions } = client.chat`: the rest of the chain is gone.
      const isTail = all.length > 1 && endsWith(parts, all);
      if (!endsWith(all, parts) && !isTail) continue;
      const found = endsWith(names, parts)
        ? match({
            base: chain.at(-parts.length)!.of,
            sdk,
            session: options?.session,
            sf,
            sources,
          })
        : null;
      const callee = parts.join('.');
      if (found === 'other') continue;
      if (!found) {
        const distinct = parts.length > 1 && used.has(sdk.package);
        const from = () => importBehind(sf, chain[0].of)?.ref.specifier;
        if (
          distinct ||
          imports.any.has(sdk.package) ||
          givesClient({
            file: resolveImport({
              from: sf.fileName,
              specifier: from() ?? '',
              files: sources,
            }),
            pkg: sdk.package,
            sources,
          })
        )
          lost.push(callee);
        continue;
      }
      known = true;
      if (!options) {
        others.add(callee);
        break;
      }
      const { client, session } = found;
      const { isUnread, ...provider } = clientProvider(client);
      calls.push({
        file: sf.fileName,
        line,
        callee,
        ...factsOf({
          options,
          callee,
          own: node.arguments[0],
          session: session?.arguments[0],
          sources,
        }),
        provider: { ...provider, evidence: `${EVIDENCE}${sdk.package}` },
        isUnreadAddress: !!isUnread,
        options,
        package: sdk.package,
        clientFile: client.file,
        call: node,
      });
      break;
    }
    if (!known && lost.length) untraced.add(lost[0]);
  }
  return {
    calls,
    untraced: [...untraced].sort(),
    others: [...others].sort(),
  };
}

const EVIDENCE = 'client of ';

/** The direct calls whose output options cannot be read (`create(params)`, a
 * format passed in): their missing schema is unknown, not absent. */
export function unreadOptions({
  touchpoints,
  sources,
}: {
  touchpoints: readonly Pick<
    Touchpoint,
    'id' | 'file' | 'line' | 'callee' | 'provider'
  >[];
  sources: Sources;
}): Set<string> {
  return new Set(
    touchpoints
      .filter(({ file, line, callee, provider }) => {
        const pkg = provider.evidence?.startsWith(EVIDENCE)
          ? provider.evidence.slice(EVIDENCE.length)
          : null;
        const options = FORMS.find(
          (f) => f.sdk.package === pkg && f.parts.join('.') === callee
        )?.options;
        const sf = sources.get(file);
        const call = sf && callAt(sf, { line, callee });
        if (!options || !call) return false;
        const own = call.arguments[0];
        const chat = options.session
          ? chainOf(call.expression).at(-callee.split('.').length)?.of
          : undefined;
        const opened =
          chat && !optionAt(own, 'config')
            ? originOf({ node: chat, sf, sources, hops: 1 })
            : null;
        const from =
          opened && 'node' in opened && ts.isCallExpression(opened.node)
            ? opened.node.arguments[0]
            : own;
        return outputOf(options, from) === 'unread';
      })
      .map((t) => t.id)
  );
}
