import type { ProposalItem } from './proposal-schema';

const DELIMITER = 'RETRO_EOF';
/** Bash single quotes: nothing inside is expanded; a ' becomes '\''. */
const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
const pointer = (e: ProposalItem['evidence'][number]) =>
  'digestKey' in e
    ? `digest: ${e.digestKey}`
    : `${e.path}${e.line ? `:${e.line}` : ''}`;

/**
 * The inbox draft for one approved item (retro plan R6a): a fenced bash block that files the
 * issue with gh in the current project (no --repo). The body holds item fields only, never
 * digest content; the quoted heredoc delimiter keeps it literal.
 */
export function renderDraft(
  item: ProposalItem,
  run: { runId: string; date: string }
): string {
  const body = [
    item.change,
    '',
    ...(item.target ? [`Target: ${item.target}`] : []),
    'Evidence:',
    ...item.evidence.map((e) => `- ${pointer(e)}`),
    `Rung: ${item.rung} (${item.classification})`,
    `Done when: ${item.verify ?? 'to be defined by the owner'}`,
    `From retro ${run.runId} on ${run.date}`,
  ];
  const command = `gh issue create --title ${quote(item.title)} --label retro --body-file - <<'${DELIMITER}'`;
  return ['```bash', command, ...body, DELIMITER, '```', ''].join('\n');
}
