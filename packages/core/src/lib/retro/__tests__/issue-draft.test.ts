/** @jest-environment node */
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { renderDraft, titlesIn } from '../issue-draft';
import { ProposalItemSchema, type ProposalItem } from '../proposal-schema';
import { MODEL_ITEM, RULE_ITEM } from './items.fixture';

const rule = ProposalItemSchema.parse(RULE_ITEM);
const model = ProposalItemSchema.parse(MODEL_ITEM);

const RUN = { runId: 'r1', date: '2026-12-13' };
const HOSTILE = `it's "$(touch pwned)" and \`touch pwned2\``;

/** Runs the draft's bash block in a temp dir, with a fake gh that prints its argv and stdin. */
async function runDraft(draft: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-gh-'));
  const gh =
    '#!/bin/sh\nfor a in "$@"; do printf "ARG:%s\\n" "$a"; done\necho STDIN:\ncat\n';
  await writeFile(path.join(dir, 'gh'), gh);
  await chmod(path.join(dir, 'gh'), 0o755);
  const script = draft.replace(/^```bash\n/, '').replace(/```\n$/, '');
  const PATH = `${dir}${path.delimiter}${process.env.PATH}`;
  const run = promisify(execFile);
  const { stdout } = await run('bash', ['-c', script], {
    cwd: dir,
    env: { ...process.env, PATH },
  });
  return { stdout, dir };
}

describe('renderDraft', () => {
  it('keeps $(…), backticks and quotes literal in the title and the body', async () => {
    const item = { ...model, title: HOSTILE, change: HOSTILE };
    const { stdout, dir } = await runDraft(renderDraft(item, RUN));
    const [args, stdin] = stdout.split('STDIN:\n');
    expect(args).toContain(`ARG:${HOSTILE}\n`);
    expect(stdin.startsWith(`${HOSTILE}\n`)).toBe(true);
    expect(await readdir(dir)).toEqual(['gh']); // nothing ran: no pwned files
  });

  it('labels it retro, names no repository, and writes the body from item fields only', async () => {
    const draft = renderDraft(rule, RUN);
    expect(draft).not.toMatch(/--repo/); // gh files it in the current project
    const { stdout } = await runDraft(draft);
    expect(stdout).toMatch(/^ARG:--label\nARG:retro\n/m);
    expect(stdout.split('STDIN:\n')[1]).toBe(
      [
        rule.change,
        '',
        'Evidence:',
        '- digest: lanes',
        'Rung: CL-TEST (mechanical)',
        'Done when: to be defined by the owner',
        'From retro r1 on 2026-12-13',
        '',
      ].join('\n')
    );
  });

  it('rejects a field line equal to the delimiter, a triple backtick, or a two-line title', () => {
    const draft = (patch: Partial<ProposalItem>) => () =>
      renderDraft({ ...model, ...patch }, RUN);
    expect(draft({ change: 'a\nRETRO_EOF\nb' })).toThrow(/RETRO_EOF/);
    expect(draft({ title: 'x ``` y' })).toThrow(/backtick/);
    expect(draft({ title: 'one\ntwo' })).toThrow(/one line/);
  });
});

describe('titlesIn', () => {
  it('reads the title of every gh issue create line, double- or single-quoted', () => {
    const inbox = [
      '## Competitive analysis',
      '',
      '```bash',
      'gh issue create --label competitive-analysis --title "feat: one \\"quoted\\"" --body "x"',
      'gh issue create --title "keep \\q, drop \\$ \\` \\\\" --body "x"', // as bash reads them
      '```',
      '',
      renderDraft({ ...model, title: "it's two" }, RUN),
    ].join('\n');
    expect(titlesIn(inbox)).toEqual([
      'feat: one "quoted"',
      'keep \\q, drop $ ` \\',
      "it's two",
    ]);
  });
});
