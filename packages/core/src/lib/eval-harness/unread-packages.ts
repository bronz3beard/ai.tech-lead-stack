/** AI packages a parsed file uses whose calls no rule reads. */
import ts from 'typescript';

import { PARSED_SDKS, UNREAD_PACKAGES } from '../stack/ai-rules';
import { type ImportRef, importsOf, oncePer, requiresOf } from './ast';
import { detectSdkCalls, SDK_FUNCTIONS } from './detect-sdk-calls';
import { packageNamed } from './package-scripts';

/** A class loads what it extends; every other `extends` and `implements` is
 * for types. */
const isBaseClass = ({ parent }: ts.Node) =>
  ts.isHeritageClause(parent) &&
  parent.token === ts.SyntaxKind.ExtendsKeyword &&
  ts.isClassLike(parent.parent);

/** The names a file uses, and only as types: TypeScript leaves their import
 * out, so nothing of the package runs. */
const typeNames = oncePer((sf: ts.SourceFile) => {
  const types = new Set<string>();
  const values = new Set<string>();
  const visit = (node: ts.Node, inType: boolean): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) (inType ? types : values).add(node.text);
    if (ts.isExpressionWithTypeArguments(node) && isBaseClass(node)) {
      visit(node.expression, false);
      node.typeArguments?.forEach((t) => visit(t, true));
      return;
    }
    const isType =
      inType || ts.isTypeNode(node) || ts.isInterfaceDeclaration(node);
    ts.forEachChild(node, (child) => visit(child, isType));
  };
  visit(sf, false);
  return new Set([...types].filter((name) => !values.has(name)));
});

const isForTypes = (sf: ts.SourceFile, ref: ImportRef) => {
  const names = [
    ref.defaultName,
    ref.namespace,
    ...ref.named.map((n) => n.local),
  ].filter((name) => name !== null);
  return (
    ref.typeOnly ||
    (names.length > 0 && names.every((name) => typeNames(sf).has(name)))
  );
};

/** What a file imports or requires as it runs, as it is written there. */
export const loadedBy = (sf: ts.SourceFile): string[] => [
  ...importsOf(sf)
    .filter((ref) => !isForTypes(sf, ref))
    .map((ref) => ref.specifier),
  ...requiresOf(sf),
];

const isUnread = (name: string) =>
  UNREAD_PACKAGES.some((entry) =>
    entry.endsWith('/') ? name.startsWith(entry) : name === entry
  );

/** `openai` for `npm:openai@6`, `jsr:` and `https://esm.sh/`, as Deno writes
 * an import. */
const ofDeno = (specifier: string) =>
  /^(?:(?:npm|jsr):\/?|https:\/\/esm\.sh\/)((?:@[^/]+\/)?[^/@?]+)/.exec(
    specifier
  )?.[1];
/** The packages with rules, which know the plain name only. */
const WITH_RULES = new Set([
  'ai',
  '@openai/openai',
  ...PARSED_SDKS.map((sdk) => sdk.package),
]);

/** An AI package by its name in the registry. */
export const isAiPackage = (name: string) =>
  isUnread(name) || WITH_RULES.has(name);

/** `@langchain/openai` is of the family of `langchain`. A package with rules
 * is meant alone. */
export function isOfFamily(name: string, other: string): boolean {
  if (name === other) return true;
  const [own] = /\w+/.exec(name) ?? [];
  return isUnread(name) && isUnread(other) && /\w+/.exec(other)?.[0] === own;
}

/** The packages with a call of that name, for a client that is not traced. */
export const sdksWith = (call: string) =>
  PARSED_SDKS.filter(
    ({ forms, others }) =>
      forms.some((form) => form.calls.includes(call)) || others?.includes(call)
  ).map((sdk) => sdk.package);

/** The packages a file loads, by their names in the registry. */
export const packagesLoaded = (sf: ts.SourceFile) =>
  loadedBy(sf).map((specifier) => ofDeno(specifier) ?? packageNamed(specifier));

/** The AI packages a file loads whose calls no rule reads. */
export function unreadPackages(sf: ts.SourceFile): string[] {
  const names = loadedBy(sf).flatMap((specifier) => {
    const deno = ofDeno(specifier);
    const name = deno ?? packageNamed(specifier);
    return isUnread(name) || (deno && WITH_RULES.has(deno)) ? [name] : [];
  });
  return [...new Set(names)].sort();
}

/** What else of `ai` calls a model: the exports of its versions 4 to 7 on
 * 2026-12-27. */
const UNREAD_OF_AI = new Set([
  'ToolLoopAgent',
  'Experimental_Agent',
  'generateImage',
  'experimental_generateImage',
  'generateSpeech',
  'experimental_generateSpeech',
  'experimental_streamSpeech',
  'streamSpeechTranslation',
  'transcribe',
  'experimental_transcribe',
  'streamTranscription',
  'experimental_streamTranscribe',
  'experimental_streamTranslate',
  'experimental_generateVideo',
  'experimental_startVideo',
  'experimental_startBatch',
  'experimental_streamTextLowMemory',
  'experimental_streamLanguageModelCall',
  'experimental_decide',
  'experimental_evaluate',
  'experimental_extract',
  'extractSummary',
  'rerank',
]);

/** The uses of `ai` that no rule reads: by name, and whether its calls may be
 * hidden (`import('ai')`, `require`, a new export, a wrapper around them) in a
 * file where none was found. */
export function unreadOfAi(sf: ts.SourceFile) {
  const refs = importsOf(sf).filter(
    (ref) => ref.specifier === 'ai' && !isForTypes(sf, ref)
  );
  const named = refs
    .flatMap((ref) => ref.named)
    .filter((n) => !typeNames(sf).has(n.local))
    .map((n) => n.imported);
  const hidden =
    requiresOf(sf).includes('ai') ||
    refs.some((ref) => !ref.named.length) ||
    named.some((name) => SDK_FUNCTIONS.has(name));
  return {
    names: [...new Set(named)].filter((n) => UNREAD_OF_AI.has(n)).sort(),
    hidden: hidden && !detectSdkCalls(sf).length,
  };
}
