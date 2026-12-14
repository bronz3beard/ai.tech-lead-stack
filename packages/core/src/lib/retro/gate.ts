import { appendFile, readFile } from 'node:fs/promises';

import { renderDraft, titlesIn } from './issue-draft';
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

const ANSWERS = ['approve', 'reject', 'skip'] as const;
type Answer = (typeof ANSWERS)[number];

/**
 * Shows each proposal's exact issue draft and asks until the human types approve, reject or skip.
 * An approved title the inbox already holds is skipped. The approved drafts
 * are appended to the inbox once, at the end, under `## retro <date> <runId>`;
 * the inbox is never rewritten.
 */
export async function runGate({
  proposals,
  inbox,
  date,
  ask,
  show,
}: {
  proposals: ProposalsFile;
  inbox: string;
  date: string;
  ask: (question: string) => Promise<string>;
  show: (text: string) => void;
}): Promise<string> {
  const before = await readFile(inbox, 'utf8').catch((error) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  });
  const titles = new Set(titlesIn(before));
  const count = { approve: 0, reject: 0, skip: 0 };
  const drafts: string[] = [];
  for (const item of proposals.items) {
    const draft = renderDraft(item, { runId: proposals.runId, date });
    show(draft);
    let answer = '';
    while (!ANSWERS.includes(answer as Answer)) {
      answer = (await ask('Type approve, reject or skip: ')).trim();
    }
    if (answer === 'approve' && titles.has(item.title)) {
      show(`Already in the inbox, skipped: ${item.title}`);
      answer = 'skip';
    }
    count[answer as Answer] += 1;
    if (answer !== 'approve') continue;
    titles.add(item.title);
    drafts.push(draft);
  }
  if (drafts.length > 0) {
    const heading = `## retro ${date} ${proposals.runId}`;
    await appendFile(inbox, `\n${heading}\n\n${drafts.join('\n')}`);
  }
  return `approved ${count.approve}, rejected ${count.reject}, skipped ${count.skip}; nothing else written`;
}
