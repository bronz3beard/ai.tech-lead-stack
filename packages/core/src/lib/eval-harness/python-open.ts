/**
 * Which parts of a Python test or eval a person still has to write: a recipe
 * stops there with `NOT_WRITTEN`. Pure.
 */
import type { Lexed } from './lex';
import { NOT_WRITTEN } from './not-written';
import { blocksOf, type Line, stringsIn, testsIn } from './python-blocks';

/** `raise NotImplementedError("Not written yet")`; the same words in a comment
 * or in a value leave nothing open. */
export const isOpenLine = (lexed: Pick<Lexed, 'strings'>, line: Line) =>
  /(?:^|:)\s*raise\b/.test(line.text) &&
  stringsIn(lexed, line).some((s) => s.text.includes(NOT_WRITTEN));

/** Whether a file has open parts and no written test beside them. */
export function isAllOpen({
  text,
  lexed,
}: {
  text: string;
  lexed: Pick<Lexed, 'code' | 'strings'>;
}): boolean {
  if (!text.includes(NOT_WRITTEN)) return false;
  const blocks = blocksOf(lexed);
  const open = new Set(
    blocks.filter((b) => b.lines.some((l) => isOpenLine(lexed, l)))
  );
  return open.size > 0 && testsIn(blocks).every((t) => open.has(t));
}
