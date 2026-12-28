/**
 * The words a recipe has in the place of what a person still has to write. A
 * test, an eval or a judge with these words stops there, so it proves nothing,
 * whatever else was filled in. Pure, and it imports nothing: the scan and the
 * recipes both need it.
 */
export const NOT_WRITTEN = 'Not written yet';

/** They stop a program: `throw new Error('…`, `raise X, "…`, `panic("…`. */
const STOPS = new RegExp(
  `\\b(?:throw|raise|panic|fail|Fatal|TODO)\\b[^;]{0,80}?["'\`]${NOT_WRITTEN}`
);

/** A line that is only a comment, in any of the languages. */
const COMMENTS = /^[^\S\n]*(?:\/[/*]|[#*]\s).*$/gm;

/** Whether a program still stops with them; not one that only has them in a text
 * or a comment. */
export const isUnwritten = (text: string) =>
  text.includes(NOT_WRITTEN) && STOPS.test(text.replace(COMMENTS, ''));
