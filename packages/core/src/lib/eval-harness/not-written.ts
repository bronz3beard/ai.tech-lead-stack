/**
 * The words a recipe has in the place of what a person still has to write. A
 * test, an eval or a judge with these words stops there, so it proves nothing,
 * whatever else was filled in. Pure, and it imports nothing: the scan and the
 * recipes both need it.
 */
export const NOT_WRITTEN = 'Not written yet';

/** What the recipes stop with: `raise X("…`, `raise X, "…`, `throw new \X('…`,
 * `t.Fatal("…`, `panic!("…`. */
const STOPS = new RegExp(
  `\\b(?:(?:throw|raise)\\b[\\s(]{0,9}(?:new\\s+)?(?:[\\\\\\w.:]+\\s*[(,])?|(?:panic!?|fail|Fatal|TODO)\\()\\s*["'\`]${NOT_WRITTEN}`,
  'g'
);

/** A line that is only a comment, in any of the languages. */
const COMMENTS = /^[^\S\n]*(?:\/[/*]|[#*]\s).*$/gm;
const STRINGS = /"[^"\n]*"|'[^'\n]*'/g;
/** Before a stop in its line: it need not come to it. */
const MAY_PASS =
  /\b(?:if|else|elif|elsif|elseif|unless|case|when|catch|except|rescue|guard|or|and)\b|&&|\|\||\?|^\s*[\w:]+(?:\([^()]*\))?\s*=>/;
/** `… if text.empty?` after a stop of Ruby. */
const IF_AFTER = /^[^"'`\n]*["'`]\)?\s*(?:if|unless)\b/;
/** The first line of code that need not run: `} else {`, `except X:`, `None =>`. */
const OPENS_BRANCH =
  /^\s*(?:\}\s*)?(?:(?:if|else|elif|elsif|elseif|unless|case|when|catch|except|rescue|guard)\b|default\s*(?::|->)|[\w:]+(?:\([^()]*\))?\s*=>)/;

const indentOf = (line: string) => line.search(/\S/);

/** Whether the code after `before`, in a line below `above`, is in a branch: a
 * line above it with less space before it opens one. */
function isInBranch(before: string, above: readonly string[]): boolean {
  if (MAY_PASS.test(before.replace(STRINGS, ''))) return true;
  let indent = indentOf(`${before}x`);
  for (let i = above.length - 1; i >= 0 && indent > 0; i -= 1) {
    const own = indentOf(above[i]);
    if (own < 0 || own >= indent) continue;
    if (OPENS_BRANCH.test(above[i])) return true;
    // `) {` ends a condition that begins further up, with the same space.
    indent = above[i][own] === ')' ? own + 1 : own;
  }
  return false;
}

/** Whether a program always stops with them; not one that has them under a
 * condition, in another text or in a comment. For the languages that are not
 * parsed. */
export function isUnwritten(text: string): boolean {
  if (!text.includes(NOT_WRITTEN)) return false;
  const code = text.replace(COMMENTS, '');
  const above: string[] = [];
  let read = 0;
  for (const m of code.matchAll(STOPS)) {
    const lines = code.slice(read, m.index).split('\n');
    const before = lines.pop()!;
    for (const line of lines) above.push(line);
    read = m.index - before.length;
    const after = code.slice(m.index + m[0].length).split('\n', 1)[0];
    if (!IF_AFTER.test(after) && !isInBranch(before, above)) return true;
  }
  return false;
}
