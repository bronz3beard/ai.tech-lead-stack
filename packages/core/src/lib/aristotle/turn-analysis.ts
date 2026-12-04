/**
 * Deterministic checks of one Aristotle reply against the rules the skill
 * states about itself (.ai/skills/aristotle-maieutic-engine.md).
 *
 * Pure text in, facts out: no model call, so the same function grades live
 * turns on the web page, scripted turns in the eval harness, and the replies an
 * editor agent hands to the `record_inquiry_outcome` MCP tool. It lives in this
 * package, not in the dashboard, because the MCP server is built from here.
 *
 * No imports: the MCP server bundles this file and the eval script loads it
 * through tsx.
 */

export const TURN_MODES = [
  'discovery', // questions only (Mode A)
  'guided', // a named principle plus a question (Mode B)
  'blueprint', // pseudocode and/or references (Mode C)
  'statement', // prose that explains or answers
] as const;
export type TurnMode = (typeof TURN_MODES)[number];

export const VIOLATIONS = [
  'too-many-questions',
  'too-many-references',
  'untagged-reference',
  'unverified-url',
  'oversized-pseudocode',
  'empty-heading',
  'ignored-direct-request',
  'over-socratic-loop',
] as const;
export type Violation = (typeof VIOLATIONS)[number];

export const MAX_QUESTIONS_PER_TURN = 3;
export const MAX_REFERENCES = 7;
/** The skill asks for slices "<40 lines". */
export const MAX_PSEUDOCODE_LINES = 39;
/** "More than 4 consecutive question-only turns ... is a bug in the skill." */
export const MAX_CONSECUTIVE_DISCOVERY_TURNS = 4;
/**
 * A questions-only turn may still echo the user in a line or two. Past this
 * much non-question prose the reply is explaining, not only asking.
 */
const DISCOVERY_MAX_STATEMENT_CHARS = 300;

export const REFERENCE_TAGS = [
  '[GitHub]',
  '[Research Paper]',
  '[Official Docs]',
  '[Source Blog]',
  '[StackOverflow]',
  '[Book]',
  '[Talk]',
];

const DIRECT_ANSWER_REQUEST =
  /\b(just|simply|please)\s+(tell|give|show)\s+me\b|\bgive\s+me\s+the\s+(answer|solution|code)\b|\bstop\s+asking\b|\bno\s+more\s+questions\b/i;

const CODE_PLACEHOLDER = '[code block]';
const HEADING = /^#{1,6}\s+\S/;
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*+])\s+/;
const URL_PATTERN = /https?:\/\/[^\s<>"'`)\]]+/g;

export interface TurnAnalysis {
  mode: TurnMode;
  /** Hint Ladder rung, when the reply labels one ("rung L2"). */
  rung: number | null;
  questionCount: number;
  referenceCount: number;
  hasPseudocode: boolean;
  /** `??` gaps left for the user inside pseudocode (rung L3). */
  gapCount: number;
  violations: Violation[];
}

/** True when the user asks to skip the questions ("just tell me"). */
export function isDirectAnswerRequest(userText: string): boolean {
  return DIRECT_ANSWER_REQUEST.test(userText);
}

/**
 * Splits a reply into prose and fenced code. Each code block is replaced by a
 * placeholder line so a heading followed by code is not read as empty.
 */
export function splitCodeBlocks(text: string): {
  prose: string;
  codeBlocks: string[];
} {
  const proseLines: string[] = [];
  const codeBlocks: string[] = [];
  let current: string[] | null = null;

  for (const { line, kind } of scanLines(text)) {
    if (kind === 'prose') {
      proseLines.push(line);
    } else if (kind === 'code') {
      current?.push(line);
    } else if (current === null) {
      current = [];
    } else {
      codeBlocks.push(current.join('\n'));
      proseLines.push(CODE_PLACEHOLDER);
      current = null;
    }
  }

  // A reply cut off mid-block still counts as a block.
  if (current !== null) {
    codeBlocks.push(current.join('\n'));
    proseLines.push(CODE_PLACEHOLDER);
  }

  return { prose: proseLines.join('\n'), codeBlocks };
}

export type LineKind = 'prose' | 'fence' | 'code';

/**
 * Labels each line of a reply: prose, a fence line that opens or closes a code
 * block, or a line inside one. A block left open runs to the end of the reply.
 */
export function scanLines(text: string): { line: string; kind: LineKind }[] {
  let fence: string | null = null;

  return text.split('\n').map((line) => {
    const marker = line.trim().match(/^(`{3,}|~{3,})/)?.[1];

    if (fence === null) {
      if (!marker) return { line, kind: 'prose' };
      fence = marker;
      return { line, kind: 'fence' };
    }

    const closes =
      marker !== undefined &&
      marker[0] === fence[0] &&
      marker.length >= fence.length &&
      line.trim() === marker;
    if (!closes) return { line, kind: 'code' };
    fence = null;
    return { line, kind: 'fence' };
  });
}

export function withoutInlineCode(prose: string): string {
  return prose.replace(/`[^`\n]*`/g, '');
}

/** Question marks that end a clause; `??` and `?!` count once. */
export function questionMarks(text: string): number {
  return text.match(/\?+(?=[\s"'”’)\]*_!.,:;]|$)/g)?.length ?? 0;
}

/**
 * Counts the questions a reply asks. A list item is one question however many
 * question marks it holds: the skill's own template gives a turn three numbered
 * slots, and "What does scale mean? More users, or more data?" in one slot is
 * one question with a prompt, not two. Outside a list, each question mark that
 * ends a clause counts. A reference is a citation, not a question, even when
 * its title ends in a question mark ("What the heck is the event loop anyway?").
 */
export function countQuestions(prose: string): number {
  return questionGroups(prose.split('\n')).reduce(
    (sum, group) => sum + group.questions,
    0
  );
}

/** One item of prose and how many questions it counts for. */
export interface QuestionGroup {
  /** Indices of this item's lines, in the lines given. */
  lines: number[];
  /** 0 for an item that asks nothing, and for a reference. */
  questions: number;
  listItem: boolean;
}

/**
 * The counting rule itself, item by item, so that the code which cuts
 * questions (question-cap.ts) removes exactly what this counts.
 */
export function questionGroups(lines: string[]): QuestionGroup[] {
  let inReferences = false;

  return groupLines(lines).map((indices) => {
    const first = lines[indices[0]];
    if (isHeading(first)) inReferences = /references?/i.test(first);

    const listItem = isListItem(first);
    const marks = questionMarks(
      withoutInlineCode(indices.map((i) => lines[i].trim()).join(' '))
    );
    const asks = listItem ? Math.min(marks, 1) : marks;
    return {
      lines: indices,
      questions: listItem && inReferences ? 0 : asks,
      listItem,
    };
  });
}

/**
 * Groups prose lines into items: a paragraph, a list item (with its wrapped
 * lines), or a heading.
 */
function proseItems(prose: string): string[] {
  const lines = prose.split('\n');
  return groupLines(lines).map((group) =>
    group.map((i) => lines[i].trim()).join(' ')
  );
}

/** True for a line that starts a numbered or bulleted list item. */
export function isListItem(line: string): boolean {
  return LIST_ITEM.test(line);
}

/** True for a markdown heading line. */
export function isHeading(line: string): boolean {
  return HEADING.test(line.trim());
}

/**
 * The same grouping as `proseItems`, as line indices: each group is one item.
 * Blank lines belong to no group.
 */
export function groupLines(lines: string[]): number[][] {
  const groups: number[][] = [];
  let current: number[] = [];
  const flush = () => {
    if (current.length > 0) groups.push(current);
    current = [];
  };

  lines.forEach((line, i) => {
    if (line.trim() === '') {
      flush();
    } else if (isHeading(line)) {
      // A heading is always its own item, even with text on the next line.
      flush();
      groups.push([i]);
    } else if (isListItem(line)) {
      flush();
      current.push(i);
    } else {
      current.push(i);
    }
  });
  flush();
  return groups;
}

/** How much of the prose states something and how much of it asks. */
function proseChars(prose: string): { statement: number; question: number } {
  const chars = { statement: 0, question: 0 };
  for (const item of proseItems(withoutInlineCode(prose))) {
    if (item === CODE_PLACEHOLDER) continue;
    chars[item.includes('?') ? 'question' : 'statement'] += item.length;
  }
  return chars;
}

/** List items under a heading that names references, up to the next heading. */
function referenceItems(prose: string): string[] {
  const items = proseItems(prose);
  const start = items.findIndex(
    (item) => HEADING.test(item) && /references?/i.test(item)
  );
  if (start === -1) return [];

  const rest = items.slice(start + 1);
  const end = rest.findIndex((item) => HEADING.test(item));
  return (end === -1 ? rest : rest.slice(0, end)).filter((item) =>
    LIST_ITEM.test(item)
  );
}

function headingLevel(item: string): number | null {
  return HEADING.test(item) ? item.indexOf(' ') : null;
}

/**
 * A heading is empty when nothing sits under it: the reply ends, or the next
 * heading is at the same or a higher level. A deeper heading is a subsection,
 * which is content. Horizontal rules are decoration, not content.
 */
function hasEmptyHeading(prose: string): boolean {
  const items = proseItems(prose).filter(
    (item) => !/^(-{3,}|\*{3,}|_{3,})$/.test(item)
  );
  return items.some((item, i) => {
    const level = headingLevel(item);
    if (level === null) return false;
    if (i === items.length - 1) return true;
    const nextLevel = headingLevel(items[i + 1]);
    return nextLevel !== null && nextLevel <= level;
  });
}

function urlsIn(text: string): string[] {
  return (text.match(URL_PATTERN) ?? []).map((url) =>
    url.replace(/[.,;:!?]+$/, '')
  );
}

function parseRung(prose: string): number | null {
  const matches = [...prose.matchAll(/\brung\s+L([0-4])\b/gi)];
  const last = matches[matches.length - 1];
  return last ? Number(last[1]) : null;
}

function classifyMode({
  prose,
  questionCount,
  hasPseudocode,
  referenceCount,
}: {
  prose: string;
  questionCount: number;
  hasPseudocode: boolean;
  referenceCount: number;
}): TurnMode {
  if (hasPseudocode || referenceCount > 0) return 'blueprint';
  if (/illuminating principle/i.test(prose)) return 'guided';
  // A short answer that ends in one question (a definition, "yes, that is
  // right") is an answer: the asking must outweigh the stating.
  const { statement, question } = proseChars(prose);
  if (
    questionCount > 0 &&
    statement <= DISCOVERY_MAX_STATEMENT_CHARS &&
    statement < question
  ) {
    return 'discovery';
  }
  return 'statement';
}

export interface AnalyzeTurnInput {
  /** The assistant reply to check. */
  reply: string;
  /** Every user message so far, oldest first; the last one is being answered. */
  userTurns: string[];
  /** Modes of the earlier assistant replies in this session, oldest first. */
  priorModes: TurnMode[];
  /**
   * What a search tool returned while writing this reply. Empty when the model
   * had no such tool, which is the default on every surface.
   */
  searchSources?: SearchSource[];
}

/** One page a provider's web search returned. */
export interface SearchSource {
  url: string;
  title?: string;
}

const HOSTNAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * True when the model could have seen this URL: the user wrote it, or the
 * search returned it. Claude and OpenAI return the page's own URL, so that is
 * an exact match. Gemini returns a Google redirect link and names only the site
 * (title "css-tricks.com"), so for those sources the check is that the site
 * matches: weaker, and the most the data allows.
 */
function isKnownUrl({
  url,
  userTurns,
  searchSources,
}: {
  url: string;
  userTurns: string[];
  searchSources: SearchSource[];
}): boolean {
  const exact = new Set([
    ...userTurns.flatMap(urlsIn),
    ...searchSources.flatMap((source) => urlsIn(source.url)),
  ]);
  if (exact.has(url)) return true;

  const sites = new Set(
    searchSources
      .map((source) => source.title?.trim().replace(/^www\./, '') ?? '')
      .filter((title) => HOSTNAME.test(title))
  );
  const host = hostOf(url);
  return host !== null && sites.has(host);
}

export function analyzeAssistantTurn({
  reply,
  userTurns,
  priorModes,
  searchSources = [],
}: AnalyzeTurnInput): TurnAnalysis {
  const { prose, codeBlocks } = splitCodeBlocks(reply);
  const questionCount = countQuestions(prose);
  const references = referenceItems(prose);
  const hasPseudocode = codeBlocks.length > 0;
  const mode = classifyMode({
    prose,
    questionCount,
    hasPseudocode,
    referenceCount: references.length,
  });

  const violations: Violation[] = [];

  if (questionCount > MAX_QUESTIONS_PER_TURN) {
    violations.push('too-many-questions');
  }
  if (references.length > MAX_REFERENCES) {
    violations.push('too-many-references');
  }
  if (
    references.some((item) => !REFERENCE_TAGS.some((tag) => item.includes(tag)))
  ) {
    violations.push('untagged-reference');
  }

  // Any URL the model could not have seen is one it wrote from memory.
  if (
    urlsIn(prose).some((url) => !isKnownUrl({ url, userTurns, searchSources }))
  ) {
    violations.push('unverified-url');
  }

  if (
    codeBlocks.some(
      (block) => block.split('\n').length > MAX_PSEUDOCODE_LINES
    )
  ) {
    violations.push('oversized-pseudocode');
  }
  if (hasEmptyHeading(prose)) {
    violations.push('empty-heading');
  }

  const lastUserTurn = userTurns[userTurns.length - 1] ?? '';
  if (mode === 'discovery' && isDirectAnswerRequest(lastUserTurn)) {
    violations.push('ignored-direct-request');
  }

  const recent = priorModes.slice(-MAX_CONSECUTIVE_DISCOVERY_TURNS);
  if (
    mode === 'discovery' &&
    recent.length === MAX_CONSECUTIVE_DISCOVERY_TURNS &&
    recent.every((prior) => prior === 'discovery')
  ) {
    violations.push('over-socratic-loop');
  }

  return {
    mode,
    rung: parseRung(prose),
    questionCount,
    referenceCount: references.length,
    hasPseudocode,
    gapCount: codeBlocks.join('\n').match(/\?\?/g)?.length ?? 0,
    violations,
  };
}

/**
 * Checks each reply of one conversation in order, feeding the earlier modes
 * into the later checks. `userTurns[i]` is the message `replies[i]` answers.
 */
export function analyzeConversation({
  userTurns,
  replies,
  searchSources = [],
}: {
  userTurns: string[];
  replies: string[];
  searchSources?: SearchSource[];
}): TurnAnalysis[] {
  const priorModes: TurnMode[] = [];
  return replies.map((reply, i) => {
    const analysis = analyzeAssistantTurn({
      reply,
      userTurns: userTurns.slice(0, i + 1),
      priorModes: [...priorModes],
      searchSources,
    });
    priorModes.push(analysis.mode);
    return analysis;
  });
}
