#!/usr/bin/env node
/**
 * Fails a pull request whose description does not say how to merge it
 * (AGENTS.md, "Git discipline").
 *
 * The description needs a "## Merging" (or "### Merging") heading with two
 * list items under it: one whose label holds "order" and one whose label holds
 * "conflict", each with words after the label. HTML comments do not count as
 * words, so the pull request template as it comes fails. A label is the text
 * before the first ":" or the bold start of the item, which is how both the
 * template ("- Merge order: after #12") and a tool that writes its own text
 * ("- **Order.** Merge ...") pass the same rule.
 *
 * A value that only puts the answer off ("TBD", "later", "?") does not count
 * either. The check cannot judge more than that: whether the stated order is
 * right stays with the reviewer.
 *
 * The description must also name its issues, so GitHub links them: a closing
 * keyword anywhere ("Closes #12"), or a "## Related issues" item that names an
 * issue number or link, or says "none".
 *
 * Pull requests whose text no person or agent writes are let through:
 * Dependabot's and the release pull request. They are known by their author,
 * which GitHub sets. A branch name would not do: anyone can choose one.
 *
 * Usage (CI): PR_BODY=... PR_AUTHOR=... node scripts/check-pr-merging.mjs
 */
import { fileURLToPath } from 'node:url';

const ITEM = /^\s*[-*] (?:\*\*(.+?)\*\*|([^:]+):)\s*(.*)$/;

/** Dependabot, and the GitHub App that release-please acts as (release-please.yml). */
const EXEMPT_AUTHORS = ['dependabot[bot]', 'tech-lead-stack-release[bot]'];

/** A value that says nothing yet. */
const PUT_OFF = /^(?:tbd|tba|todo|later|see later|n\/a|[?.\-–—]+)\.?$/i;

/** True for a pull request whose description is written by a tool we do not control. */
export function isExempt(author) {
  return EXEMPT_AUTHORS.includes(author);
}

/**
 * The text without HTML comments. An unclosed "<!--" runs to the end, as GitHub
 * hides it. Repeated until nothing changes, so removing one comment cannot
 * leave a new "<!--" behind ("<!<!---->--"). `gap` replaces each comment: a
 * space stops the text around one from joining into a word ("Clo<!---->ses").
 */
function withoutComments(text, gap = '') {
  let previous;
  do {
    previous = text;
    text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, gap);
  } while (text !== previous);
  return text;
}

/**
 * The lines under the first heading called `title`, up to the next heading of
 * its level or above. Null when there is no such heading.
 */
function section(body, title) {
  const lines = withoutComments(body).split(/\r?\n/);
  const heading = new RegExp(`^#{2,3} ${title}\\s*$`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return null;
  const level = lines[start].indexOf(' ');
  const rest = lines.slice(start + 1);
  const next = new RegExp(`^#{1,${level}} `);
  const end = rest.findIndex((line) => next.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

/** The list items of a section as { label, value }, lower-case label. */
function labelledItems(lines) {
  // A wrapped item continues on indented lines: read them as part of it.
  const items = [];
  for (const line of lines) {
    if (/^\s{2,}\S/.test(line) && items.length > 0) {
      items[items.length - 1] += ` ${line.trim()}`;
    } else {
      items.push(line);
    }
  }
  return items
    .map((item) => item.match(ITEM))
    .filter(Boolean)
    .map((match) => ({
      label: (match[1] ?? match[2]).toLowerCase(),
      value: match[3].trim(),
    }));
}

/** What the description lacks; empty when it says the order and the conflicts. */
export function findProblems(body) {
  const merging = section(body, 'Merging');
  if (merging === null) return ['it has no "## Merging" section'];

  const labelled = labelledItems(merging);
  const says = (word) =>
    labelled.some(
      (item) =>
        item.label.includes(word) &&
        item.value !== '' &&
        !PUT_OFF.test(item.value)
    );

  return [
    ...(says('order')
      ? []
      : [
          '"## Merging" does not say the merge order ("- Merge order: any order", or which open pull requests go first)',
        ]),
    ...(says('conflict')
      ? []
      : [
          '"## Merging" does not say the conflicts ("- Conflicts: none expected", or per file how to resolve it)',
        ]),
  ];
}

/** A GitHub closing keyword with an issue number, e.g. "Closes #12". */
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#\d+/i;

/** An issue number or link, or an explicit "none". */
const NAMES_ISSUES = /#\d+|\/issues\/\d+|^none\b/i;

/**
 * What the description lacks about its issues; empty when it names them. A
 * closing keyword anywhere counts (tools such as calibrate open with
 * "Closes #12"), otherwise "## Related issues" must name an issue or say none.
 */
export function findIssueProblems(body) {
  // Quoted lines are the template's guidance, which shows "Closes #12" itself.
  const text = withoutComments(body, ' ')
    .split(/\r?\n/)
    .filter((line) => !/^\s*>/.test(line))
    .join('\n');
  if (CLOSING.test(text)) return [];
  const related = section(body, 'Related issues');
  const names = (related ? labelledItems(related) : []).some(
    (item) => item.label.includes('issue') && NAMES_ISSUES.test(item.value)
  );
  return names
    ? []
    : [
        '"## Related issues" does not name an issue ("- Issues: Closes #12", "Part of #12", or "none")',
      ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const author = process.env.PR_AUTHOR ?? '';
  if (isExempt(author)) {
    console.log(`Merging section: not required for ${author}.`);
    process.exit(0);
  }
  const body = process.env.PR_BODY ?? '';
  const problems = [...findProblems(body), ...findIssueProblems(body)];
  if (problems.length > 0) {
    console.error(
      'The pull request description does not say how to merge it or which issues it belongs to:'
    );
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error(
      'Edit the description (the template in .github/pull_request_template.md has the sections). This check runs again when you save it.'
    );
    process.exit(1);
  }
  console.log(
    'PR description: the merge order, the conflicts and the related issues are stated.'
  );
}
