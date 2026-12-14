/**
 * The touchpoint inventory of a target repo (plan E1): walk, parse, detect,
 * sort, validate. Reads files only; no model, network or child process (LR2).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parseSource } from './ast';
import { blastOf, signalsIn } from './blast';
import {
  classifyProvider,
  factoriesIn,
  modelIdOf,
  sortCandidates,
} from './classify-provider';
import { detectSafeguards } from './detect-safeguards';
import { detectSdkCalls } from './detect-sdk-calls';
import {
  compareTouchpoints,
  INVENTORY_SCHEMA_VERSION,
  type InventoryFile,
  inventoryFileSchema,
  type Touchpoint,
} from './inventory-schema';
import { walk } from './walk';

export async function buildInventory({
  root,
  mode,
}: {
  root: string;
  mode: InventoryFile['mode'];
}): Promise<InventoryFile> {
  const { code, notScanned } = await walk(root);
  const read = (f: string) => readFile(path.join(root, f), 'utf8');
  const sources = await Promise.all(
    code.map(async (f) => parseSource({ path: f, text: await read(f) }))
  );
  const candidates = sortCandidates(sources.flatMap(factoriesIn));
  const touchpoints: Touchpoint[] = [];
  for (const sf of sources) {
    const own = signalsIn(sf);
    for (const { call, ...sdk } of detectSdkCalls(sf))
      touchpoints.push({
        ...sdk,
        provider: classifyProvider({ sf, call, candidates }),
        modelId: modelIdOf({ sf, call }),
        ...detectSafeguards({ sf, call }),
        role: 'subject',
        ...blastOf(own),
      });
  }
  return inventoryFileSchema.parse({
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    mode,
    touchpoints: touchpoints.sort(compareTouchpoints),
    notScanned,
  });
}
