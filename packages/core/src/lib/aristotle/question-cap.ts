/**
 * The hard stop behind the skill's question limit: removes every question past
 * the third from a reply. A model can be told the limit and still break it, so
 * this is done by code, after the model, and holds whatever the model wrote.
 *
 * It counts exactly as the checker does (`questionGroups`): a list item is one
 * question, outside a list each question mark that ends a clause is one, and a
 * reference is none. Code blocks and references are never touched. Nothing is added or reworded: text is only
 * removed, whole list items or whole sentences at a time.
 */
import {
  countQuestions,
  isHeading,
  MAX_QUESTIONS_PER_TURN,
  questionGroups,
  questionMarks,
  scanLines,
  splitCodeBlocks,
  withoutInlineCode,
} from './turn-analysis';

export interface CappedReply {
  text: string;
  /** Questions removed; 0 when the reply was already inside the limit. */
  cut: number;
}

const asked = (text: string) => questionMarks(withoutInlineCode(text));
const countIn = (reply: string) => countQuestions(splitCodeBlocks(reply).prose);

/** Sentence ends, closing quotes and markdown markers included. */
const SENTENCE_BREAK = /(?<=[.?!]["'”’)\]*_]*)\s+/;
const RULE_LINE = /^(-{3,}|\*{3,}|_{3,})$/;

/** Splits index lists into runs of neighbouring lines. */
function contiguousRuns(indices: number[]): number[][] {
  const runs: number[][] = [];
  for (const index of indices) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === index - 1) last.push(index);
    else runs.push([index]);
  }
  return runs;
}

/**
 * Removes headings that the cut left with nothing under them, so the repair
 * does not trade one broken rule (too many questions) for another (an empty
 * heading). Repeats, because removing a subsection can empty its parent.
 */
function dropEmptyHeadings(lines: string[]): string[] {
  const scanned = scanLines(lines.join('\n'));
  const level = (line: string) => line.trim().indexOf(' ');

  const emptyAt = scanned.findIndex(({ line, kind }, i) => {
    if (kind !== 'prose' || !isHeading(line)) return false;
    const next = scanned
      .slice(i + 1)
      .find((entry) => entry.kind !== 'prose' || !isBlankOrRule(entry.line));
    if (!next) return true;
    return (
      next.kind === 'prose' &&
      isHeading(next.line) &&
      level(next.line) <= level(line)
    );
  });

  if (emptyAt === -1) return lines;
  return dropEmptyHeadings(lines.filter((_, i) => i !== emptyAt));
}

function isBlankOrRule(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || RULE_LINE.test(trimmed);
}

/** Collapses the blank runs a removal leaves behind; code blocks excepted. */
function collapseBlankRuns(lines: string[]): string[] {
  const scanned = scanLines(lines.join('\n'));
  return lines.filter((line, i) => {
    if (scanned[i].kind !== 'prose' || line.trim() !== '') return true;
    const previous = lines[i - 1];
    return (
      i > 0 && !(scanned[i - 1].kind === 'prose' && previous.trim() === '')
    );
  });
}

export function capQuestions(
  reply: string,
  max: number = MAX_QUESTIONS_PER_TURN
): CappedReply {
  const before = countIn(reply);
  if (before <= max) return { text: reply, cut: 0 };

  const scanned = scanLines(reply);
  const lines = scanned.map((entry) => entry.line);
  const proseAt = scanned.flatMap((entry, i) =>
    entry.kind === 'prose' ? [i] : []
  );
  const textOf = (indices: number[]) =>
    indices.map((i) => lines[i].trim()).join(' ');

  // Line index -> its new text, or null when the line is removed.
  const changes = new Map<number, string | null>();
  let kept = 0;

  for (const group of questionGroups(proseAt.map((i) => lines[i]))) {
    // Nothing asked here (prose, or a reference whose title has a "?").
    if (group.questions === 0) continue;
    const indices = group.lines.map((i) => proseAt[i]);

    if (group.listItem) {
      if (kept < max) kept += 1;
      else indices.forEach((i) => changes.set(i, null));
      continue;
    }

    // A paragraph may sit on both sides of a code block: each side is cut on
    // its own so no text moves across the block.
    for (const run of contiguousRuns(indices)) {
      const text = textOf(run);
      const marks = asked(text);
      if (marks === 0) continue;
      if (kept + marks <= max) {
        kept += marks;
        continue;
      }

      const sentences = text.split(SENTENCE_BREAK).filter((sentence) => {
        const asks = asked(sentence);
        if (kept + asks > max) return false;
        kept += asks;
        return true;
      });
      const indent = lines[run[0]].match(/^\s*/)?.[0] ?? '';
      run.forEach((i, position) =>
        changes.set(
          i,
          position === 0 && sentences.length > 0
            ? indent + sentences.join(' ')
            : null
        )
      );
    }
  }

  let result = collapseBlankRuns(
    dropEmptyHeadings(
      lines.flatMap((line, i) => {
        if (!changes.has(i)) return [line];
        const next = changes.get(i);
        return next == null ? [] : [next];
      })
    )
  );

  // The guarantee does not rest on the sentence splitter: if anything is still
  // over the limit, the last item that asks a question goes, until it holds.
  while (countIn(result.join('\n')) > max) {
    const at = scanLines(result.join('\n')).flatMap((entry, i) =>
      entry.kind === 'prose' ? [i] : []
    );
    const last = questionGroups(at.map((i) => result[i])).findLast(
      (group) => group.questions > 0
    );
    if (!last) break;
    const drop = new Set(last.lines.map((i) => at[i]));
    result = result.filter((_, i) => !drop.has(i));
  }

  const text = result.join('\n').trimEnd();
  return { text, cut: before - countIn(text) };
}
