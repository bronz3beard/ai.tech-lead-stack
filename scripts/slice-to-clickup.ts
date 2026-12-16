#!/usr/bin/env node
/**
 * slice-to-clickup.ts
 *
 * Optional tracker adapter. Turns a checked slice-set into one ClickUp task
 * description per slice. The slice-set stays the source of truth; this script
 * only renders, through the single formatter in clickup-format.ts, and creates
 * nothing in a tracker.
 *
 * Usage:
 *   node scripts/check-slice.mjs --json <slice-set.md> \
 *     | npx tsx scripts/slice-to-clickup.ts <slice-set.md>
 *
 * Prints a JSON array of { name, description }. Exit codes: 0 ok · 2 usage.
 */
import fs from 'fs';
import {
  assembleDocument,
  checklist,
  code,
  renderTable,
  section,
} from './clickup-format';

/** The part of the derived index (check-slice --json) this adapter reads. */
export interface SliceIndex {
  slices: {
    n: number;
    total: number;
    title: string;
    /** 1-based, inclusive lines of the slice inside the slice-set. */
    startLine: number;
    endLine: number;
    acceptance: { id: string; test: string; failsBecause: string }[];
  }[];
}

export interface TrackerTask {
  name: string;
  description: string;
}

const CHECKLISTS = ['Definition of Ready', 'Definition of Done'];
const CHECKBOX = /^- \[( |x)\] (.+)$/;

/** Splits a slice's lines into its `## ` sections; fences are left alone. */
function sections(lines: string[]): { heading: string; body: string[] }[] {
  const out: { heading: string; body: string[] }[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const heading = inFence ? null : /^## (.+)$/.exec(line);
    if (heading) out.push({ heading: heading[1], body: [] });
    // Rules only separate sections on the page; a task description needs none.
    else if (inFence || line.trim() !== '---') out.at(-1)?.body.push(line);
  }
  return out;
}

/**
 * One task per slice, in slice order.
 *
 * @param index The derived index of the slice-set.
 * @param setText The slice-set Markdown the index was derived from.
 */
export function sliceSetToTasks(
  index: SliceIndex,
  setText: string
): TrackerTask[] {
  const lines = setText.split(/\r?\n/);
  return index.slices.map((slice) => {
    // Skip the title line: the task name carries it.
    const blocks = sections(lines.slice(slice.startLine, slice.endLine)).map(
      ({ heading, body }) => {
        if (CHECKLISTS.includes(heading)) {
          const items = body
            .map((line) => CHECKBOX.exec(line))
            .filter((match): match is RegExpExecArray => match !== null)
            .map((match) => ({ text: match[2], checked: match[1] === 'x' }));
          return section(heading, checklist(items));
        }
        if (heading === 'Acceptance tests') {
          const rows = slice.acceptance.map((ac) => [
            ac.id,
            code(ac.test),
            ac.failsBecause,
          ]);
          const table = {
            headers: ['AC', 'Test file', 'Fails first because'],
            rows,
          };
          return section(heading, renderTable(table, 'pipe', 'task'));
        }
        return section(heading, body.join('\n').trim());
      }
    );
    return {
      name: `[SLICE ${slice.n}/${slice.total}] ${slice.title}`,
      description: assembleDocument(blocks),
    };
  });
}

if (require.main === module) {
  const [setPath] = process.argv.slice(2);
  if (!setPath) {
    console.error(
      'Usage: node scripts/check-slice.mjs --json <slice-set.md> | npx tsx scripts/slice-to-clickup.ts <slice-set.md>'
    );
    process.exit(2);
  }
  // File descriptor 0 is stdin: the index is piped in from check-slice.
  const index: SliceIndex = JSON.parse(fs.readFileSync(0, 'utf8'));
  const tasks = sliceSetToTasks(index, fs.readFileSync(setPath, 'utf8'));
  process.stdout.write(`${JSON.stringify(tasks, null, 2)}\n`);
}
