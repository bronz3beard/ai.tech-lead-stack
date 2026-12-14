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
  if (item.title.includes('\n')) throw new Error('a title must be one line');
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
  if (body.some((line) => line.split('\n').includes(DELIMITER))) {
    throw new Error(`a field line equals the heredoc delimiter ${DELIMITER}`);
  }
  if ([command, ...body].some((line) => line.includes('```'))) {
    throw new Error(
      'a field holds a triple backtick, which would end the block'
    );
  }
  return ['```bash', command, ...body, DELIMITER, '```', ''].join('\n');
}

/** A --title in double quotes (backslash escapes) or in single quotes ('\'' escapes). */
const TITLE = /--title (?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'\\'')*)')/;

/** The title of every `gh issue create` line in the inbox, for dedupe. */
export function titlesIn(inbox: string): string[] {
  return inbox.split('\n').flatMap((line) => {
    const m = line.startsWith('gh issue create') ? TITLE.exec(line) : null;
    if (!m) return [];
    return [
      m[1] !== undefined
        ? m[1].replace(/\\([\\$`"])/g, '$1') // bash keeps any other backslash
        : m[2].replaceAll(`'\\''`, "'"),
    ];
  });
}
