/**
 * @file structure.mjs
 * @description What a slice built from the template must contain, in what
 * order, and where a rendered slice differs. Used by scripts/check-slice.mjs.
 *
 * A structure item is a string: `title`, a heading line, `label:<name>`,
 * `line:<fixed text or checkbox prefix>` or `prompt:<fixed text or prefix>`.
 */

/** `Word:` or `Two words:` at the start of a technical prompt line. */
const PROMPT_PREFIX = /^([A-Z][A-Za-z ]*?):(?: |$)/;
/** Fixed part of a Definition of Done checkbox, such as `- [ ] Deployable: `. */
const CHECKBOX_PREFIX = /^- \[ \] [^:{]+: /;
/** Start of the technical prompt's first line, which names the slice. */
const PROMPT_FIRST_LINE = 'Implement "';
/** Technical prompt prefix → the Technical details block it belongs to. */
const PROMPT_BLOCK_FOR = { 'Frontend:': 'Frontend', 'Backend:': 'Backend' };
/** Scope → the side that slice does not build. */
const DROPPED_BLOCK = {
  'Frontend only': 'Backend',
  'Backend only': 'Frontend',
};

/**
 * The ordered structure a slice must have. Template lines that hold a
 * `{placeholder}` and are not checkboxes are free text, so they are left out.
 *
 * @param {import('./tokenize.mjs').Token[]} templateTokens
 * @param {object} options
 * @param {string | undefined} options.scope The slice's "Scope" value. A
 *   single-sided scope drops the other side's block and prompt line.
 * @param {boolean} options.hasPoints Whether the slice lists contract points.
 *   Without any, the "Confirmer" label is not expected.
 * @returns {{
 *   structure: string[],
 *   fixedLines: Set<string>,
 *   linePrefixes: string[],
 *   promptPrefixes: string[],
 *   excludedPromptPrefixes: string[],
 * }} The structure, plus the matchers `actualStructure` needs.
 */
export function expectedStructure(templateTokens, { scope, hasPoints }) {
  const dropBlock = DROPPED_BLOCK[scope] ?? null;
  const keep = (t) => {
    const inDroppedBlock =
      dropBlock &&
      t.block === dropBlock &&
      t.section === '## Technical details';
    const confirmer = t.kind === 'label' && t.text === 'Confirmer';
    return !inDroppedBlock && (hasPoints || !confirmer);
  };

  const structure = [];
  const fixedLines = new Set();
  const linePrefixes = [];
  const promptPrefixes = [];
  // Prefixes of the dropped side. Kept so the slice's own use of one is still
  // reported, and the diff flags it as extra.
  const excludedPromptPrefixes = [];

  for (const t of templateTokens.filter(keep)) {
    if (t.kind === 'title') structure.push('title');
    else if (t.kind === 'heading') structure.push(t.text);
    else if (t.kind === 'label') structure.push(`label:${t.text}`);
    // A line without placeholders must appear in the slice word for word.
    else if (t.kind === 'line' && !t.text.includes('{')) {
      structure.push(`line:${t.text}`);
      fixedLines.add(t.text);
      // A checkbox with a placeholder: only the part before the value is fixed.
    } else if (t.kind === 'line' && CHECKBOX_PREFIX.test(t.text)) {
      const prefix = CHECKBOX_PREFIX.exec(t.text)[0];
      structure.push(`line:${prefix}`);
      linePrefixes.push(prefix);
    } else if (t.kind === 'prompt') {
      const prefix = t.text.startsWith(PROMPT_FIRST_LINE)
        ? PROMPT_FIRST_LINE
        : PROMPT_PREFIX.exec(t.text)?.[0].trim();
      if (prefix && PROMPT_BLOCK_FOR[prefix] === dropBlock && dropBlock) {
        excludedPromptPrefixes.push(prefix);
      } else if (prefix) {
        structure.push(`prompt:${prefix}`);
        promptPrefixes.push(prefix);
        // Fixed prompt sentences count; `-` bullet lists are free text.
      } else if (
        t.text.trim() &&
        !t.text.includes('{') &&
        !t.text.startsWith('-')
      ) {
        structure.push(`prompt:${t.text}`);
        fixedLines.add(t.text);
      }
    }
  }
  return {
    structure,
    fixedLines,
    linePrefixes,
    promptPrefixes,
    excludedPromptPrefixes,
  };
}

/**
 * The slice's structure in the same item format as `expectedStructure`. Lines
 * that match no fixed line or prefix are the slice's own content and are
 * skipped.
 *
 * @param {import('./tokenize.mjs').Token[]} sliceTokens
 * @param {ReturnType<typeof expectedStructure>} expected
 * @returns {string[]} Structure items in document order.
 */
export function actualStructure(
  sliceTokens,
  { fixedLines, linePrefixes, promptPrefixes, excludedPromptPrefixes }
) {
  const structure = [];
  const startsWithAny = (prefixes, text) =>
    prefixes.find((p) => text.startsWith(p));

  for (const t of sliceTokens) {
    if (t.kind === 'title') structure.push('title');
    else if (t.kind === 'heading') structure.push(t.text);
    else if (t.kind === 'label') structure.push(`label:${t.text}`);
    else if (t.kind === 'line' && fixedLines.has(t.text))
      structure.push(`line:${t.text}`);
    else if (t.kind === 'line' && startsWithAny(linePrefixes, t.text))
      structure.push(`line:${startsWithAny(linePrefixes, t.text)}`);
    else if (t.kind === 'prompt') {
      const prefix =
        startsWithAny(promptPrefixes, t.text) ??
        startsWithAny(excludedPromptPrefixes, t.text);
      if (prefix) structure.push(`prompt:${prefix}`);
      else if (fixedLines.has(t.text)) structure.push(`prompt:${t.text}`);
    }
  }
  return structure;
}

/**
 * Compares two structures item by item.
 *
 * @param {string[]} expected Structure from `expectedStructure`.
 * @param {string[]} actual Structure from `actualStructure`.
 * @returns {string[]} At most one error: a missing or extra item shifts every
 *   item after it, so later differences would only be noise.
 */
export function diffStructure(expected, actual) {
  const length = Math.max(expected.length, actual.length);
  for (let i = 0; i < length; i++) {
    if (expected[i] === actual[i]) continue;
    const show = (item) => JSON.stringify(item ?? '(end)');
    return [
      `Structure differs at item ${i + 1}: expected ${show(expected[i])}, found ${show(actual[i])}.`,
    ];
  }
  return [];
}

/**
 * Structure differences between one rendered slice and the template. The
 * slice's own Scope and contract points decide which optional parts it needs.
 *
 * @param {import('./tokenize.mjs').Token[]} sliceTokens
 * @param {import('./tokenize.mjs').Token[]} templateTokens
 * @returns {string[]} Empty when the structure matches.
 */
export function checkStructure(sliceTokens, templateTokens) {
  const scope = sliceTokens.find(
    (t) => t.kind === 'label' && t.text === 'Scope'
  )?.value;
  const hasPoints = sliceTokens.some(
    (t) =>
      t.section === '## Unconfirmed contract points' &&
      t.kind === 'line' &&
      /^- \*\*A\d+\*\* /.test(t.text)
  );
  const expected = expectedStructure(templateTokens, { scope, hasPoints });
  return diffStructure(
    expected.structure,
    actualStructure(sliceTokens, expected)
  );
}
