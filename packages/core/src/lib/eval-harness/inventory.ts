/**
 * The touchpoint inventory of a target repo (plan E1): walk, parse, detect,
 * sort, validate. Reads files only; no model, network or child process (LR2).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

import { callsOf, importsOf, parseSource } from './ast';
import { blastOf, pathSignals, signalsIn } from './blast';
import {
  classifyProvider,
  factoriesIn,
  modelIdOf,
  sortCandidates,
} from './classify-provider';
import { detectOther } from './detect-other';
import { detectPrompt } from './detect-prompts';
import { detectUnparsed } from './detect-rules';
import { detectSafeguards } from './detect-safeguards';
import { detectSdkCalls } from './detect-sdk-calls';
import { detectParsedSignals } from './detect-signals';
import { resolveImport } from './import-graph';
import {
  compareTouchpoints,
  INVENTORY_SCHEMA_VERSION,
  type InventoryFile,
  inventoryFileSchema,
  type Touchpoint,
} from './inventory-schema';
import { readCapped } from './read-capped';
import { isTestPath, walk } from './walk';

/** Fields only SDK calls can set; other touchpoints get these values. */
const NO_CALL_FACTS: Pick<
  Touchpoint,
  | 'modelId'
  | 'usesTools'
  | 'usesSchema'
  | 'hasOutputCap'
  | 'hasRetry'
  | 'hasContextBudget'
  | 'safeguardEvidence'
  | 'role'
> = {
  modelId: null,
  usesTools: false,
  usesSchema: false,
  hasOutputCap: false,
  hasRetry: false,
  hasContextBudget: false,
  safeguardEvidence: [],
  role: 'subject',
};

/** SDKs the full parse does not know; a file that imports one is named. */
const DIRECT_SDKS = new Set([
  'openai',
  '@anthropic-ai/sdk',
  '@google/genai',
  'ollama',
]);

/** The direct SDKs a parsed file imports or `require`s. */
function directSdksIn(sf: ts.SourceFile): string[] {
  const required = callsOf(sf).flatMap(({ node, callee, receiver }) => {
    const [first] = node.arguments;
    return callee === 'require' &&
      !receiver &&
      first &&
      ts.isStringLiteral(first)
      ? [first.text]
      : [];
  });
  const names = [...importsOf(sf).map((r) => r.specifier), ...required];
  return [...new Set(names)].filter((s) => DIRECT_SDKS.has(s)).sort();
}

export async function buildInventory({
  root,
  mode,
}: {
  root: string;
  mode: InventoryFile['mode'];
}): Promise<InventoryFile> {
  const { code, unparsed, prompts, stack } = await walk(root);
  const read = (f: string) => readFile(path.join(root, f), 'utf8');
  const sources = await Promise.all(
    code.map(async (f) => parseSource({ path: f, text: await read(f) }))
  );
  const files = new Set(code);
  const byFile = new Map(sources.map((sf) => [sf.fileName, sf]));
  const candidates = sortCandidates(sources.flatMap(factoriesIn));
  const touchpoints: Touchpoint[] = [];
  for (const sf of sources) {
    const own = signalsIn(sf);
    const before = touchpoints.length;
    for (const { call, ...sdk } of detectSdkCalls(sf))
      touchpoints.push({
        ...sdk,
        provider: classifyProvider({ sf, call, candidates }),
        modelId: modelIdOf({ sf, call }),
        ...detectSafeguards({ sf, call }),
        role: 'subject',
        ...blastOf(own),
      });
    for (const other of detectOther(sf)) {
      // The MCP tool handlers live in the files the server imports (one level).
      const handlers =
        other.class !== 'mcp-tool-surface'
          ? []
          : importsOf(sf).flatMap(({ specifier }) => {
              const f = resolveImport({ from: sf.fileName, specifier, files });
              const handler = f ? byFile.get(f) : undefined;
              return handler ? signalsIn(handler) : [];
            });
      touchpoints.push({
        id: other.id,
        file: other.file,
        line: other.line,
        callee: other.callee,
        class: other.class,
        provider: other.provider,
        ...NO_CALL_FACTS,
        ...blastOf([...own, ...handlers]),
      });
    }
    const known = touchpoints.length > before || factoriesIn(sf).length > 0;
    const signals = isTestPath(sf.fileName)
      ? []
      : detectParsedSignals({ sf, known });
    for (const signal of signals)
      touchpoints.push({ ...signal, ...NO_CALL_FACTS, ...blastOf(own) });
  }
  const { texts, skipped } = await readCapped({ root, files: unparsed });
  const limits = [
    ...skipped,
    ...sources.flatMap((sf) => {
      const direct = directSdksIn(sf);
      return direct.length && !isTestPath(sf.fileName)
        ? [
            `${sf.fileName}: imports ${direct.join(', ')}; calls to it are not detected`,
          ]
        : [];
    }),
  ];
  for (const { file, text } of texts) {
    const found = detectUnparsed({ file, text });
    if (found.unmatched.length)
      limits.push(
        `${file}: imports ${found.unmatched.join(', ')}, but no known call form was found`
      );
    for (const { modelId, ...t } of found.touchpoints)
      touchpoints.push({
        ...t,
        ...NO_CALL_FACTS,
        modelId,
        ...blastOf(pathSignals(file)),
      });
  }
  for (const file of prompts) {
    const prompt = detectPrompt({ path: file, text: await read(file) });
    if (prompt) touchpoints.push({ ...prompt, ...NO_CALL_FACTS });
  }
  return inventoryFileSchema.parse({
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    mode,
    touchpoints: touchpoints.sort(compareTouchpoints),
    stack,
    limits: limits.sort(),
    filesRead: sources.length + texts.length,
  });
}
