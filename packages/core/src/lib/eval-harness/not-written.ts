/**
 * The words a recipe has in the place of what a person still has to write. A
 * test, an eval or a judge with these words stops there, so it proves nothing,
 * whatever else was filled in. Pure, and it imports nothing: the scan and the
 * recipes both need it.
 */
export const NOT_WRITTEN = 'Not written yet';

/** Whether the text of a program still has them. */
export const isUnwritten = (text: string) => text.includes(NOT_WRITTEN);
