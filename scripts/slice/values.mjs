/**
 * @file values.mjs
 * @description Value and cross-field rules of one slice: fixed-choice fields
 * hold an allowed value, and fields that depend on each other agree. Used by
 * scripts/check-slice.mjs. The allowed values must stay in step with the
 * template in .ai/skills/vertical-slice-template.md.
 */

/** `# [SLICE n/N] <title>`; captures n, N and the title. */
export const TITLE = /^# \[SLICE (\d+)\/(\d+)\] (\S.*)$/;

const SCOPES = ['Full-stack', 'Frontend only', 'Backend only'];
const SOURCES = ['Stubbed contract, then real', 'Real contract', 'N/A'];
const FLAG_REMOVAL = 'Flag owner removes at go-live.';
/** `R1, R2`: the inventory rows a slice covers. */
const COVERS = /^R\d+(, R\d+)*$/;

/**
 * The fields the rules read, taken once from a slice's tokens.
 *
 * @param {import('./tokenize.mjs').Token[]} tokens
 */
export function sliceFacts(tokens) {
  /** Value of the first `- **<label>:**` field, or undefined. */
  const value = (label) =>
    tokens.find((t) => t.kind === 'label' && t.text === label)?.value;
  /** Text after `- [ ] <name>: ` in the Definition of Done, or undefined. */
  const checkbox = (name) =>
    tokens
      .find((t) => t.kind === 'line' && t.text.startsWith(`- [ ] ${name}: `))
      ?.text.slice(`- [ ] ${name}: `.length);
  /** Content lines and labels under one `## …` section. */
  const section = (heading) =>
    tokens.filter(
      (t) => t.section === heading && (t.kind === 'line' || t.kind === 'label')
    );

  const titleMatch = TITLE.exec(
    tokens.find((t) => t.kind === 'title')?.text ?? ''
  );
  const scope = value('Scope');
  const counterpart = value('Counterpart') ?? '';
  const flag = value('Flag required') ?? '';
  const kinds = [
    ['full-stack', counterpart === 'N/A: full-stack'],
    [
      'not-needed',
      /^Not needed: no (backend|frontend) change$/.test(counterpart),
    ],
    ['missing', counterpart === '⚠ none found'],
    ['found', /^\S+ — .+$/.test(counterpart)],
  ];
  return {
    tokens,
    value,
    checkbox,
    section,
    n: titleMatch ? Number(titleMatch[1]) : null,
    total: titleMatch ? Number(titleMatch[2]) : null,
    title: titleMatch?.[3] ?? null,
    scope,
    singleSided: scope === 'Frontend only' || scope === 'Backend only',
    counterpart,
    /** One of the four allowed forms, or null when it matches none. */
    counterpartKind: kinds.find(([, matches]) => matches)?.[0] ?? null,
    flag,
    flagged: /^yes: `[^`]+`$/.test(flag),
  };
}

/** Title, numbering and covered rows: slices keep a clear order. */
function checkIdentity(facts, { n, total }) {
  const errors = [];
  if (facts.n === null) {
    errors.push('Title must match "# [SLICE n/N] <title>".');
  } else {
    const expected = `${facts.n} of ${facts.total} (implementation order)`;
    if (facts.n < 1 || facts.n > facts.total)
      errors.push('Slice number must be between 1 and N.');
    if (n && facts.n !== n)
      errors.push(`Slice number is ${facts.n}, expected ${n}.`);
    if (total && facts.total !== total)
      errors.push(`Slice total is ${facts.total}, expected ${total}.`);
    if (facts.value('Slice') !== expected)
      errors.push(`"Slice" must read "${expected}".`);
  }
  if (!COVERS.test(facts.value('Covers') ?? ''))
    errors.push('"Covers" must list inventory rows, such as "R1, R2".');
  return errors;
}

/** Scope and counterpart: a single-sided slice is one half of the work. */
function checkScope({ scope, singleSided, counterpart, counterpartKind }) {
  const errors = [];
  if (!SCOPES.includes(scope))
    errors.push(`"Scope" must be one of: ${SCOPES.join(' | ')}.`);
  if (!counterpartKind)
    errors.push(
      '"Counterpart" must be "<slice reference> — <title>", "⚠ none found", "Not needed: no backend|frontend change" or "N/A: full-stack".'
    );
  if (
    scope === 'Full-stack' &&
    counterpartKind &&
    counterpartKind !== 'full-stack'
  )
    errors.push('A full-stack slice must have "Counterpart: N/A: full-stack".');
  if (singleSided && counterpartKind === 'full-stack')
    errors.push(
      'A single-sided slice cannot have "Counterpart: N/A: full-stack".'
    );
  if (
    scope === 'Frontend only' &&
    counterpart === 'Not needed: no frontend change'
  )
    errors.push(
      'A frontend-only slice can only be "Not needed: no backend change".'
    );
  if (
    scope === 'Backend only' &&
    counterpart === 'Not needed: no backend change'
  )
    errors.push(
      'A backend-only slice can only be "Not needed: no frontend change".'
    );
  return errors;
}

/**
 * Flag, removal and data source. A flag needs a removal plan, and only a
 * full-stack slice owns the data source.
 */
function checkRelease({ value, checkbox, flag, flagged, scope, singleSided }) {
  const errors = [];
  if (!flagged && flag !== 'no')
    errors.push('"Flag required" must be "yes: `<flag name>`" or "no".');
  if (flagged && value('Removal') !== FLAG_REMOVAL)
    errors.push(`"Removal" must be "${FLAG_REMOVAL}" when a flag is required.`);
  if (flag === 'no' && value('Removal') !== 'N/A')
    errors.push('"Removal" must be "N/A" when no flag is required.');

  const deployable = checkbox('Deployable');
  if (flagged && deployable !== 'the flag hides incomplete behaviour')
    errors.push(
      '"Deployable" must be "the flag hides incomplete behaviour" when a flag is required.'
    );
  if (flag === 'no' && deployable !== 'no incomplete behaviour is reachable')
    errors.push(
      '"Deployable" must be "no incomplete behaviour is reachable" when no flag is required.'
    );

  const source = value('Source');
  if (!SOURCES.includes(source))
    errors.push(`"Source" must be one of: ${SOURCES.join(' | ')}.`);
  if (singleSided && source !== 'N/A')
    errors.push('A single-sided slice must have "Source: N/A".');
  if (scope === 'Full-stack' && source === 'N/A')
    errors.push('A full-stack slice must state its data source.');
  return errors;
}

const CONFIDENCE = ['High', 'Medium', 'Low'];
const ACTIVE_DAYS = '≤ 2 working days (hard limit)';
/** The one-line "Vertical slice" user story. */
const STORY = /^As an? \*\*.+\*\*, I can \*\*.+\*\* \[happy path\]\.$/;
/** One acceptance criterion; captures its AC number and its text. */
export const GWT =
  /^- \*\*AC(\d+)\*\* (\*\*Given\*\* .+ \*\*When\*\* .+ \*\*Then\*\* .+)$/;
/** True when the numbers run 1, 2, 3 in order. */
export const sequential = (ids) => ids.every((id, i) => id === i + 1);

/** QA can test a slice by itself unless it waits on its other half. */
function checkQaReady({ checkbox, counterpartKind }) {
  const qaReady = checkbox('QA-ready') ?? '';
  const alone =
    counterpartKind === 'full-stack' || counterpartKind === 'not-needed';
  if (alone && qaReady !== 'this slice alone')
    return ['"QA-ready" must be "this slice alone" for this counterpart.'];
  if (!alone && !/^only when counterpart .+ is complete$/.test(qaReady))
    return [
      '"QA-ready" must be "only when counterpart <slice reference | still to be created> is complete" for half of full-stack work.',
    ];
  return [];
}

/**
 * Sizing. The file limits match slice-baseline.mjs: 24 files, or up to 45
 * when the change is shallow (moves, renames, small edits per file).
 */
function checkSizing({ value }) {
  const errors = [];
  const files = value('Files (est.)') ?? '';
  const count = Number(files.split(' ')[0]);
  if (value('Active days') !== ACTIVE_DAYS)
    errors.push(`"Active days" must read "${ACTIVE_DAYS}".`);
  if (!/^\d+ \((shallow|deep)\)$/.test(files))
    errors.push('"Files (est.)" must be "<n> (shallow|deep)".');
  if (count > 45 || (count > 24 && !files.includes('shallow')))
    errors.push(
      'Over 24 files is allowed only for shallow changes, and never over 45.'
    );
  if (
    !/^\d+(\.\d+)? working days \(active \+ typical review\/QA wait\)$/.test(
      value('Expected lead time') ?? ''
    )
  )
    errors.push(
      '"Expected lead time" must be "<n.n> working days (active + typical review/QA wait)".'
    );
  if (!CONFIDENCE.includes(value('Confidence')))
    errors.push(`"Confidence" must be one of: ${CONFIDENCE.join(' | ')}.`);
  return errors;
}

/**
 * The slice's acceptance criteria, in document order.
 *
 * @returns {{ id: string, number: number, text: string }[]}
 */
export function acceptanceCriteria({ section }) {
  return section('## Acceptance criteria (GWT)')
    .map((t) => GWT.exec(t.text))
    .filter(Boolean)
    .map((m) => ({ id: `AC${m[1]}`, number: Number(m[1]), text: m[2] }));
}

/**
 * Story and acceptance criteria: one observable-behaviour sentence, and every
 * criterion in Given/When/Then form with an id, so each can be tested.
 */
function checkStory(facts) {
  const errors = [];
  const story = facts.section('## Vertical slice');
  if (story.length !== 1 || !STORY.test(story[0].text))
    errors.push(
      '"Vertical slice" must be one line: "As a **<actor>**, I can **<observable behaviour>** [happy path]."'
    );
  const lines = facts.section('## Acceptance criteria (GWT)');
  if (!lines.some((t) => GWT.test(t.text)))
    errors.push(
      'Acceptance criteria need at least one "- **AC1** **Given** … **When** … **Then** …" line.'
    );
  for (const t of lines.filter((t) => !GWT.test(t.text)))
    errors.push(
      `Acceptance criteria line is not in "- **AC<n>** Given/When/Then" form: "${t.text}".`
    );
  if (!sequential(acceptanceCriteria(facts).map((ac) => ac.number)))
    errors.push('Acceptance criterion ids must run AC1, AC2, AC3… in order.');
  return errors;
}

const CONTRACT_POINTS_OPEN =
  'every point confirmed and aligned, no `ASSUMPTION(` markers left';
const NO_CONFIRMATIONS = 'N/A: no unconfirmed points';
/** One unconfirmed contract point; captures its A-number. */
const POINT =
  /^- \*\*A(\d+)\*\* `[^`]+`: assumed .+\. Confirms: (Backend|Frontend) \(.+\)$/;
/** The confirmation row for one contract point; captures its A-number. */
const CONFIRMATION =
  /^- \*\*A(\d+)\*\* Status: (Pending|Confirmed as assumed|Corrected: .+) · Confirmed by: .+ · Aligned in code: (No|Yes)$/;
/** One Acceptance tests row; captures the AC number, the file and the reason. */
const TEST_ROW = /^- \*\*AC(\d+)\*\* `([^`]+)`: fails first because (.+)$/;
/** One line of the prompt's Tests list; captures the file and the AC ids. */
const PROMPT_TEST = /^- (\S+) \((AC\d+(?:, AC\d+)*)\): .+$/;

/**
 * Contract points. Each assumption A<n> about the other side's contract needs
 * a confirmation row; "None" and "N/A: no unconfirmed points" go together.
 */
function checkContractPoints({ section, checkbox }) {
  const errors = [];
  const numbers = (lines, shape) =>
    lines
      .map((t) => shape.exec(t.text))
      .filter(Boolean)
      .map((m) => Number(m[1]));
  const ids = (list) => list.map((n) => `A${n}`).join(', ') || 'none';

  const pointLines = section('## Unconfirmed contract points').filter(
    (t) => t.kind === 'line'
  );
  // "Filled in by …" is the template's fixed instruction line.
  const confirmationLines = section('## Contract confirmations').filter(
    (t) => t.kind === 'line' && !t.text.startsWith('Filled in by')
  );
  const points = numbers(pointLines, POINT);
  const confirmations = numbers(confirmationLines, CONFIRMATION);
  const noPoints = pointLines.length === 1 && pointLines[0].text === 'None';
  const noConfirmations =
    confirmationLines.length === 1 &&
    confirmationLines[0].text === NO_CONFIRMATIONS;

  if (!noPoints && points.length !== pointLines.length)
    errors.push(
      '"Unconfirmed contract points" must be "None" or only "- **A<n>** `<field>`: assumed … . Confirms: Backend|Frontend (…)" lines.'
    );
  if (!noConfirmations && confirmations.length !== confirmationLines.length)
    errors.push(
      `"Contract confirmations" must be "${NO_CONFIRMATIONS}" or only "- **A<n>** Status: … · Confirmed by: … · Aligned in code: No|Yes" lines.`
    );
  if (noPoints !== noConfirmations)
    errors.push(
      `"Unconfirmed contract points: None" and "Contract confirmations: ${NO_CONFIRMATIONS}" go together.`
    );
  if (!sequential(points))
    errors.push('Contract point IDs must run A1, A2, A3… in order.');
  if (points.join() !== confirmations.join())
    errors.push(
      `Contract point IDs (${ids(points)}) must match the confirmation IDs (${ids(confirmations)}).`
    );
  const contractPoints = checkbox('Contract points');
  if (points.length && contractPoints !== CONTRACT_POINTS_OPEN)
    errors.push(
      `"Contract points" must read "${CONTRACT_POINTS_OPEN}" when there are contract points.`
    );
  if (noPoints && contractPoints !== 'N/A')
    errors.push(
      '"Contract points" must be "N/A" when there are no contract points.'
    );
  return errors;
}

/** The technical prompt names the same slice and scope as the fields. */
function checkPrompt({ tokens, n, total, scope }) {
  const prompt = tokens.filter((t) => t.kind === 'prompt');
  if (prompt.length === 0)
    return [
      'The technical prompt must be a ```text block under "## Technical prompt".',
    ];
  const errors = [];
  if (n !== null && !prompt[0].text.includes(`[SLICE ${n}/${total}]`))
    errors.push(
      'The technical prompt\'s first line must name the same "[SLICE n/N]" as the title.'
    );
  const promptScope =
    prompt.find((t) => t.text.startsWith('Scope: '))?.text.slice(7) ?? '';
  if (scope && !promptScope.startsWith(scope))
    errors.push(`The technical prompt's "Scope:" must start with "${scope}".`);
  return errors;
}

/**
 * The rows under "Acceptance tests", in document order.
 *
 * @returns {{ id: string, test: string, failsBecause: string }[]}
 */
export function acceptanceTests({ section }) {
  return section('## Acceptance tests')
    .map((t) => TEST_ROW.exec(t.text))
    .filter(Boolean)
    .map((m) => ({ id: `AC${m[1]}`, test: m[2], failsBecause: m[3] }));
}

/**
 * Pairing: every acceptance criterion has one row under "Acceptance tests",
 * and the prompt's Tests list names the same file with the criterion's id.
 */
function checkPairing(facts) {
  const errors = [];
  const criteria = acceptanceCriteria(facts).map((ac) => ac.id);
  const rows = acceptanceTests(facts);
  if (facts.section('## Acceptance tests').some((t) => !TEST_ROW.test(t.text)))
    errors.push(
      '"Acceptance tests" lines must read "- **AC<n>** `<test file>`: fails first because <reason>".'
    );

  // The lines after "Tests:" in the prompt, up to the next blank line.
  const prompt = facts.tokens.filter((t) => t.kind === 'prompt');
  const start = prompt.findIndex((t) => t.text === 'Tests:') + 1;
  const end = prompt.findIndex((t, i) => i >= start && !t.text.trim());
  const listed = prompt.slice(start, end === -1 ? undefined : end);
  if (start > 0 && listed.some((t) => !PROMPT_TEST.test(t.text)))
    errors.push(
      'A "Tests:" line of the technical prompt must read "- <test file> (AC1, AC2): <behaviour it proves>".'
    );
  const promptTests = listed
    .map((t) => PROMPT_TEST.exec(t.text))
    .filter(Boolean)
    .map((m) => ({ test: m[1], ids: m[2].split(', ') }));

  for (const id of criteria) {
    const own = rows.filter((row) => row.id === id);
    if (own.length === 0)
      errors.push(`${id} has no row under "Acceptance tests".`);
    if (own.length > 1)
      errors.push(`${id} has more than one row under "Acceptance tests".`);
    for (const { test } of own.slice(0, 1))
      if (!promptTests.some((p) => p.test === test && p.ids.includes(id)))
        errors.push(
          `The technical prompt's "Tests:" list must name \`${test}\` with ${id}.`
        );
  }
  for (const { id } of rows.filter((row) => !criteria.includes(row.id)))
    errors.push(
      `"Acceptance tests" names ${id}, which is not an acceptance criterion.`
    );
  return errors;
}

/** The rule groups, in the order their errors are reported. */
const RULES = [
  checkIdentity,
  checkScope,
  checkRelease,
  checkQaReady,
  checkSizing,
  checkStory,
  checkContractPoints,
  checkPrompt,
  checkPairing,
];

/**
 * All value and cross-field errors of one slice.
 *
 * @param {import('./tokenize.mjs').Token[]} tokens Tokens of the slice.
 * @param {object} expected
 * @param {number | null} expected.n Expected slice number, or null.
 * @param {number | null} expected.total Expected slice count, or null.
 * @returns {string[]} One message per broken rule; empty when all hold.
 */
export function checkValues(tokens, expected) {
  const facts = sliceFacts(tokens);
  return RULES.flatMap((rule) => rule(facts, expected));
}
