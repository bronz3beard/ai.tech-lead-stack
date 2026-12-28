/** Names from the scanned repository as text of a Markdown report. A folder may
 * have any name. Only for what is printed: they rank by their real names. */

/** `value` with every character that could open HTML, end a code span or a
 * comment, or start a line written as `\u003c`, in each text of it. */
export const printable = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, item: unknown) =>
    typeof item === 'string'
      ? item.replace(
          /[<>`\p{Cc}\p{Zl}\p{Zp}]/gu,
          (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
        )
      : item
  );

/** A path, an id or another name as inline code. */
export const nameSpan = (name: string) => `\`${printable(name)}\``;
