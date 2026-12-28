/**
 * The touchpoint inventory of a target repo (plan E1): walk, parse, detect,
 * sort, validate. Reads files only; no model, network or child process (LR2).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type ts from 'typescript';

import { type AddressUses, addressUses } from './address-uses';
import { unreadCommandsOf } from './agent-commands';
import { blastOf, pathSignals, signalsIn } from './blast';
import {
  classifyProvider,
  isUnreadAddress,
  factoriesIn,
  modelIdOf,
  sortCandidates,
} from './classify-provider';
import { detectDirectCalls, sdkImports } from './detect-direct-calls';
import { detectOther } from './detect-other';
import { detectPrompt } from './detect-prompts';
import { detectUnparsed, mayAskAddress } from './detect-rules';
import { detectSafeguards } from './detect-safeguards';
import { detectSdkCalls } from './detect-sdk-calls';
import { detectParsedSignals, INFERENCE, numbered } from './detect-signals';
import {
  codeImportsOf,
  importersOf,
  importGraph,
  resolveImport,
  withPackages,
} from './import-graph';
import {
  compareTouchpoints,
  INVENTORY_SCHEMA_VERSION,
  type InventoryFile,
  inventoryFileSchema,
  type Touchpoint,
} from './inventory-schema';
import { lex } from './lex';
import {
  isLoaded,
  isUsedIn,
  type Listed,
  listedPackages,
  listsPackages,
} from './listed-packages';
import { installedPackages, type Manifest } from './package-scripts';
import { pythonSignals } from './python-blast';
import { readCapped, readUnparsed } from './read-capped';
import { readSources } from './read-sources';
import { readRepoMeta } from './repo-meta';
import { smallModelIn } from './small-models';
import { importedAs, sdkOf, type Sources } from './trace-client';
import {
  loadedBy,
  packagesLoaded,
  sdksWith,
  unreadOfAi,
  unreadPackages,
} from './unread-packages';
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

type Unread = InventoryFile['unreadAi'][number] & { lines: string[] };

const startLine = (file: string, names: readonly string[]) =>
  `${file}: may start an agent (${names.join(', ')}), but its name or its arguments could not be read`;
const unmatchedLine = (file: string, packages: readonly string[]) =>
  `${file}: imports ${packages.join(', ')}, but no known call form was found`;

/** Parsed files whose use of AI was not read: a client that cannot be traced, an
 * import that leads to no call here nor through this file's client, or a
 * package without rules. */
function unseenSdks({
  sources,
  byFile,
  direct,
}: {
  sources: readonly ts.SourceFile[];
  byFile: Sources;
  direct: ReadonlyMap<string, ReturnType<typeof detectDirectCalls>>;
}): Unread[] {
  const seen = new Set(
    [...direct].flatMap(([file, { calls }]) =>
      calls.flatMap((c) => [
        `${file} ${c.package}`,
        `${c.clientFile} ${c.package}`,
      ])
    )
  );
  return sources
    .filter((sf) => !isTestPath(sf.fileName))
    .flatMap((sf) => {
      const file = sf.fileName;
      const { untraced, others } = direct.get(file)!;
      const lines = [
        ...(untraced.length
          ? [
              `${file}: calls ${untraced.join(', ')} on a client that could not be traced`,
            ]
          : []),
        ...(others.length
          ? [`${file}: calls ${others.join(', ')}, which no rule reads`]
          : []),
      ];
      const ofAi = unreadOfAi(sf);
      if (ofAi.names.length)
        lines.push(
          `${file}: uses ${ofAi.names.join(', ')} of ai, which no rule reads`
        );
      // The calls named above say more about a known SDK than its import does.
      const missing =
        untraced.length || others.length
          ? []
          : loadedBy(sf)
              .flatMap((specifier) => sdkOf(specifier)?.package ?? [])
              .filter((p) => !seen.has(`${file} ${p}`));
      const imported = [
        ...new Set([
          ...missing,
          ...(ofAi.hidden ? ['ai'] : []),
          ...unreadPackages(sf),
        ]),
      ].sort();
      if (imported.length) lines.push(unmatchedLine(file, imported));
      const started = unreadCommandsOf(sf, byFile);
      if (started.length) lines.push(startLine(file, started));
      const names = [
        ...imported,
        ...ofAi.names,
        ...others,
        ...untraced,
        ...started,
      ];
      return names.length ? [{ file, names, lines }] : [];
    });
}

/** One entry for each manifest, with what no code is known to use. */
function unusedAi(listed: readonly Listed[]): Unread[] {
  return [...new Set(listed.map(({ file }) => file))].map((file) => {
    const names = listed
      .filter((l) => l.file === file)
      .map(({ name }) => name)
      .sort();
    const line = `${file}: lists ${names.join(', ')}, but no known use of ${names.length === 1 ? 'it' : 'them'} was found (tests are not counted)`;
    return { file, names, isListed: true, lines: [line] };
  });
}

/** An address that listed calls ask is a setting of those calls, and no place.
 * When that cannot be told it stays one, with the files to open. */
function placeOf({
  place,
  uses: { calls, isAsked, lost },
  mayAsk,
}: {
  place: Touchpoint;
  uses: AddressUses;
  /** A listed call has a model that is not known. */
  mayAsk: boolean;
}): Touchpoint[] {
  if (isAsked) return [place];
  if (lost.size === 0) return calls.size > 0 ? [] : [place];
  return calls.size > 0 || mayAsk
    ? [{ ...place, mayBeAskedIn: [...lost].sort() }]
    : [place];
}

export async function buildInventory({
  root,
  mode,
  walked,
  others,
  parsed,
  manifests,
}: {
  root: string;
  mode: InventoryFile['mode'];
  /** What `walk`, `readUnparsed`, `readSources` (of the code) and `readRepoMeta`
   * gave, when the caller has them. */
  walked?: Awaited<ReturnType<typeof walk>>;
  others?: Awaited<ReturnType<typeof readUnparsed>>;
  parsed?: Awaited<ReturnType<typeof readSources>>;
  manifests?: readonly Manifest[];
}): Promise<InventoryFile> {
  const listed = walked ?? (await walk(root));
  const { code, prompts, stack } = listed;
  const read = (f: string) => readFile(path.join(root, f), 'utf8');
  const { sources, skipped: unread } =
    parsed ?? (await readSources({ root, files: code }));
  const files = new Set(code);
  const meta = { root, manifestFiles: listed.manifests };
  const projects = manifests ?? (await readRepoMeta(meta)).manifests;
  const byFile = withPackages(
    new Map(sources.map((sf) => [sf.fileName, sf])),
    projects
  );
  const candidates = sortCandidates(sources.flatMap(factoriesIn));
  const touchpoints: Touchpoint[] = [];
  const used = new Set(sources.flatMap((sf) => [...sdkImports(sf).used]));
  const direct = new Map(
    sources.map((sf) => [
      sf.fileName,
      detectDirectCalls({ sf, sources: byFile, used }),
    ])
  );
  const around = {
    exportedAs: (id: ts.Identifier) => importedAs({ id, sources: byFile }),
    installed: installedPackages(projects),
  };
  const placeAt = new Map<ts.Node, Touchpoint>();
  const addresses: { sf: ts.SourceFile; at: number; place: Touchpoint }[] = [];
  const importers = importersOf(importGraph(sources, byFile));
  for (const sf of sources) {
    // What the files that import this one do, they can do with its answer.
    const own = [
      sf,
      ...(importers.get(sf.fileName) ?? []).map((f) => byFile.get(f)!),
    ].flatMap(signalsIn);
    const before = touchpoints.length;
    const calls = [
      ...detectSdkCalls(sf).map(({ call, ...sdk }) => ({
        call,
        touchpoint: {
          ...sdk,
          provider: classifyProvider({ sf, call, candidates, ...around }),
          modelId: modelIdOf({ sf, call, ...around }),
          ...detectSafeguards({ sf, call, sources: byFile }),
        },
        isUnreadAddress: isUnreadAddress({ sf, call, ...around }),
      })),
      ...direct
        .get(sf.fileName)!
        .calls.map(
          ({
            call,
            options,
            isUnreadAddress,
            package: _,
            clientFile: __,
            ...facts
          }) => ({
            call,
            isUnreadAddress,
            touchpoint: {
              ...facts,
              ...detectSafeguards({ sf, call, options, sources: byFile }),
            },
          })
        ),
    ].sort((a, b) => a.call.getStart(sf) - b.call.getStart(sf));
    // Numbered together: `ai` and `ollama` both have an `embed`.
    const id = numbered(sf.fileName);
    for (const { call, touchpoint, isUnreadAddress } of calls) {
      const { modelId } = touchpoint;
      const at = { call, modelId, isUnreadAddress, sources: byFile };
      const smallIn = smallModelIn(at);
      const place: Touchpoint = {
        ...touchpoint,
        ...(smallIn && { smallModelIn: smallIn }),
        id: id(touchpoint.callee),
        role: 'subject',
        ...blastOf(own),
      };
      placeAt.set(call, place);
      touchpoints.push(place);
    }
    for (const other of detectOther(sf, byFile)) {
      // The MCP tool handlers live in the files the server imports (one level).
      const handlers =
        other.class !== 'mcp-tool-surface'
          ? []
          : codeImportsOf(sf).flatMap((specifier) => {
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
    const known =
      touchpoints.length > before ||
      factoriesIn(sf).length > 0 ||
      sdkImports(sf).used.size > 0;
    const signals = isTestPath(sf.fileName)
      ? []
      : detectParsedSignals({ sf, known });
    for (const { address: at, ...signal } of signals) {
      const place = { ...signal, ...NO_CALL_FACTS, ...blastOf(own) };
      if (at === undefined) touchpoints.push(place);
      else addresses.push({ sf, at, place });
    }
  }
  const { code: texts, skipped } =
    others ?? (await readUnparsed({ root, ...listed }));
  const usesOf = addressUses({
    sources: byFile,
    texts,
    listed: new Set(placeAt.keys()),
    manifests: projects,
  });
  const mayAsk = [...placeAt.values()].some(
    ({ provider: { locality } }) => locality !== 'cloud' && locality !== 'local'
  );
  for (const { sf, at, place } of addresses) {
    const uses = usesOf({ sf, at });
    touchpoints.push(...placeOf({ place, uses, mayAsk }));
    const { name, locality } = place.provider;
    if (locality === 'dynamic') continue;
    // A call whose model is not known may ask the one at this address.
    for (const call of uses.calls) {
      const { provider } = placeAt.get(call)!;
      if (provider.locality !== 'dynamic' && provider.locality !== 'unknown')
        continue;
      const candidates = [...(provider.candidates ?? []), { name, locality }];
      provider.locality = 'dynamic';
      provider.candidates = sortCandidates(candidates);
    }
  }
  const unreadAi = unseenSdks({ sources, byFile, direct });
  const loaded = new Set(
    sources
      .filter((sf) => !isTestPath(sf.fileName))
      .flatMap((sf) => {
        const { calls, untraced } = direct.get(sf.fileName)!;
        const called = calls.map((c) => c.package);
        return [
          ...packagesLoaded(sf),
          ...called,
          ...untraced.flatMap(sdksWith),
        ];
      })
  );
  const languages = new Map(
    stack.flatMap((l) => l.manifests.map((file) => [file, l.id] as const))
  );
  const lists = await readCapped({
    root,
    files: [...languages.keys()].filter(listsPackages),
  });
  let listedAi = listedPackages({
    texts: lists.texts,
    languages,
    manifests: projects,
  }).filter((l) => !isLoaded(l, loaded));
  const unparsed = new Map<string, ReturnType<typeof detectUnparsed>>();
  const unsure: { asksItself: boolean; place: Touchpoint }[] = [];
  for (const { file, text } of texts) {
    const lexed = lex({ file, text });
    const found = detectUnparsed({ file, text, lexed });
    unparsed.set(file, found);
    listedAi = listedAi.filter(
      (l) => !isUsedIn(l, { file, text: lexed.uncommented })
    );
    const asksItself = lexed.strings.some((s) => INFERENCE.test(s.text));
    const { unmatched, unreadStarts = [] } = found;
    const lines = [
      ...(unmatched.length ? [unmatchedLine(file, unmatched)] : []),
      ...(unreadStarts.length ? [startLine(file, unreadStarts)] : []),
    ];
    if (lines.length)
      unreadAi.push({ file, names: [...unmatched, ...unreadStarts], lines });
    const isPython = file.endsWith('.py') && found.touchpoints.length > 0;
    const signals = isPython ? pythonSignals({ file, lexed }) : [];
    for (const { modelId, address, ...t } of found.touchpoints) {
      const place = {
        ...t,
        ...NO_CALL_FACTS,
        modelId,
        ...blastOf([...pathSignals(file), ...signals]),
      };
      if (address === undefined) touchpoints.push(place);
      else unsure.push({ asksItself, place });
    }
  }
  unreadAi.push(...unusedAi(listedAi));
  for (const { asksItself, place } of unsure) {
    const files = mayAskAddress({
      file: place.file,
      asksItself,
      all: unparsed,
    });
    touchpoints.push(files.length ? { ...place, mayBeAskedIn: files } : place);
  }
  const toOpen = touchpoints.flatMap(({ file, line, mayBeAskedIn }) =>
    mayBeAskedIn
      ? [
          `${file}:${line}: an address that may belong to a call in this list; look in ${mayBeAskedIn.join(', ')}`,
        ]
      : []
  );
  for (const file of prompts) {
    const prompt = detectPrompt({ path: file, text: await read(file) });
    if (prompt) touchpoints.push({ ...prompt, ...NO_CALL_FACTS });
  }
  return inventoryFileSchema.parse({
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    mode,
    touchpoints: touchpoints.sort(compareTouchpoints),
    stack,
    limits: [
      ...listed.skipped,
      ...unread,
      ...skipped,
      ...lists.skipped,
      ...unreadAi.flatMap((u) => u.lines),
      ...toOpen,
    ].sort(),
    unreadAi: unreadAi
      .map(({ lines: _, ...entry }) => entry)
      .sort((a, b) => (a.file < b.file ? -1 : 1)),
    filesRead: sources.length + texts.length,
  });
}
