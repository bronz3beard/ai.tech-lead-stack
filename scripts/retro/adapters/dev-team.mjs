import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Dev-team lane state file (`.dev-team/lanes/<lane>.md`) → digest fields. Free-form markdown,
 * read pointer-only (retro report §5.8): a status word, slice ids with round counts, friction paths.
 */
export async function devTeam(lanePath) {
  const text = await readFile(lanePath, 'utf8');
  const word = text.match(/^- Status:\s*(\S+)/m)?.[1].toUpperCase();
  const status = word && /^[A-Z_]{2,20}$/.test(word) ? word : null;
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^\|\s*Slice\s*\|/i.test(l)); // header row; rows run to the first non-row
  const slices = [];
  for (let i = start + 2; start >= 0 && lines[i]?.startsWith('|'); i += 1) {
    const m = lines[i].match(/^\|\s*([A-Za-z0-9.'′-]{1,12})\s*\|.*?\b(\d+) rounds?\b/);
    if (m) slices.push({ id: m[1], rounds: Number(m[2]) });
  }
  const friction = [...new Set(text.match(/\.dev-team\/friction\/[\w.-]+\.md/g) ?? [])].map((file) => ({ file }));
  // A lane without slice rounds is no signal: report why in `absent` instead of an empty `lanes`.
  const reason = status === null ? 'unparseable lane file' : 'no slice table with round counts';
  return {
    runId: path.basename(lanePath, '.md'), status,
    ...(slices.length > 0 && { lanes: [{ file: path.basename(lanePath), status, slices }] }),
    ...(friction.length > 0 && { friction }),
    absent: slices.length > 0 ? [] : [{ field: 'lanes', reason }],
  };
}
