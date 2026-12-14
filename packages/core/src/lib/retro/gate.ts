import { ProposalsFileSchema, type ProposalsFile } from './proposal-schema';
import { readValid, refused } from './retro-files';

/** The only file the gate writes to, and only by appending (retro plan R6b). */
export const INBOX = '.dev-team/inbox.md';

/**
 * Everything the gate checks before its first question: both the proposals file and the inbox
 * may be used (else 3, naming the path), and the proposals file is valid (else 1).
 */
export async function preflight(file: string): Promise<ProposalsFile | 1 | 3> {
  if ((await refused(file)) || (await refused(INBOX))) return 3;
  return (await readValid(file, ProposalsFileSchema)) ?? 1;
}
