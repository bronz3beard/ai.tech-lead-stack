/**
 * @file placeholders.mjs
 * @description Finds `{placeholder}` text that was never filled in. Used by
 * scripts/check-slice.mjs.
 */

/** Template placeholder such as `{actor}`: single-line, no nested braces. */
const PLACEHOLDER = /\{[^{}\n]+\}/g;

/**
 * @param {string} sliceText The rendered slice.
 * @param {string} templateText The template it was rendered from.
 * @param {import('./tokenize.mjs').Token[]} sliceTokens Tokens of the slice.
 * @returns {string[]} One message per placeholder found.
 */
export function checkPlaceholders(sliceText, templateText, sliceTokens) {
  const errors = [];
  // 1. Any of the template's own placeholders copied over, anywhere.
  const fromTemplate = new Set(templateText.match(PLACEHOLDER) ?? []);
  for (const placeholder of fromTemplate)
    if (sliceText.includes(placeholder))
      errors.push(`Template placeholder left in the slice: ${placeholder}`);
  // 2. Any other `{…}` in the slice's prose, such as one the writer made up.
  // The prompt block and inline code are skipped: braces are normal in code.
  for (const t of sliceTokens.filter((t) => t.kind !== 'prompt')) {
    const prose = (t.line ?? t.text).replace(/`[^`]*`/g, '');
    for (const match of prose.match(PLACEHOLDER) ?? [])
      if (!fromTemplate.has(match))
        errors.push(`Unfilled placeholder: ${match}`);
  }
  return errors;
}
