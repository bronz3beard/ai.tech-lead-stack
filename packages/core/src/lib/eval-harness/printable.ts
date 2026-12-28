/** Names from the scanned repository as text of a Markdown report. A folder may
 * have any name. Only for what is printed: they rank by their real names. */

const written = (c: string) =>
  c
    .split('')
    .map((u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('');

/** `text` with every character that nobody sees written out: some turn the text
 * around it, some start a line. */
export const withUnseen = (text: string) =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, written);

/** `value` with those characters, and every one that could open HTML or end a
 * code span or a comment, written as `\u003c`, in each text of it. */
export const printable = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
    typeof item === 'string'
      ? withUnseen(item).replace(/[<>`]/g, written)
      : item
  );

/** A path, an id or another name as inline code. */
export const nameSpan = (name: string) => `\`${printable(name)}\``;
