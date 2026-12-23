import * as os from 'os';
import * as path from 'path';
import {
  copyItemsFromRoots,
  formatCopyReport,
  type CopyReport,
} from 'knowledge-items';

/** Folders Antigravity's app, IDE and CLI keep knowledge items in. */
export const oldKiRoots = (): string[] =>
  ['antigravity', 'antigravity-ide', 'antigravity-cli'].map((surface) =>
    path.join(os.homedir(), '.gemini', surface, 'knowledge')
  );

/**
 * @desc Copies item folders from Antigravity's old folders into the store
 * (at server start and in `doctor`), with the knowledge-items package. The old
 * folders are never changed and no item is overwritten. One stderr line when
 * the run copied an item or found one that differs in both places.
 */
export async function copyOldKnowledgeItems({
  roots = oldKiRoots(),
  home,
}: { roots?: string[]; home?: string } = {}): Promise<CopyReport> {
  const report = await copyItemsFromRoots({ roots, home });
  if (report.copied.length || report.conflicts.length)
    console.error(`[tls] ${formatCopyReport(report)}`);
  return report;
}
