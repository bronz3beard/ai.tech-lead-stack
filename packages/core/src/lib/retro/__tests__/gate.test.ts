/** @jest-environment node */
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { INBOX, preflight, runGate } from '../gate';
import { renderDraft } from '../issue-draft';
import { ProposalItemSchema, ProposalsFileSchema } from '../proposal-schema';
import { RULE_ITEM } from './items.fixture';

const FILE = '.dev-team/retro/proposals/proposals.json';
const PROPOSALS = {
  schemaVersion: 1,
  runId: 'r1',
  runKind: 'dev-team',
  mode: 'script-only',
  items: [RULE_ITEM],
};
let errors: string[];
const cwd = process.cwd();
const oldPath = process.env.PATH;

/** A fake git first on PATH: check-ignore says "ignored" unless the path is named in $FAKE_GIT_TRACKED. */
beforeAll(async () => {
  const bin = await mkdtemp(path.join(os.tmpdir(), 'retro-gate-git-'));
  const git =
    '#!/bin/sh\ncase "$4" in *"$FAKE_GIT_TRACKED") exit 1;; esac\nexit 0\n';
  await writeFile(path.join(bin, 'git'), git);
  await chmod(path.join(bin, 'git'), 0o755);
  process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
});
beforeEach(async () => {
  process.chdir(await mkdtemp(path.join(os.tmpdir(), 'retro-gate-')));
  await mkdir('.dev-team/retro/proposals', { recursive: true });
  await writeFile(FILE, JSON.stringify(PROPOSALS));
  process.env.FAKE_GIT_TRACKED = 'none';
  errors = [];
  jest.spyOn(console, 'error').mockImplementation((m) => errors.push(m));
});
afterEach(() => {
  process.chdir(cwd);
  jest.restoreAllMocks();
});
afterAll(() => {
  process.env.PATH = oldPath;
  delete process.env.FAKE_GIT_TRACKED;
});

describe('preflight', () => {
  it('returns a valid proposals file when it and the inbox are ignored by git', async () => {
    expect(await preflight(FILE)).toMatchObject({
      runId: 'r1',
      items: [RULE_ITEM],
    });
  });

  it('refuses (3) a tracked proposals file or a tracked inbox, naming it', async () => {
    process.env.FAKE_GIT_TRACKED = 'proposals.json';
    expect(await preflight(FILE)).toBe(3);
    process.env.FAKE_GIT_TRACKED = 'inbox.md';
    expect(await preflight(FILE)).toBe(3);
    expect(errors).toEqual([
      expect.stringMatching(
        /^::error file=.*proposals\.json::git does not ignore/
      ),
      expect.stringMatching(
        /^::error file=\.dev-team\/inbox\.md::git does not ignore/
      ),
    ]);
  });

  it('returns 1 for an invalid proposals file', async () => {
    await writeFile(FILE, JSON.stringify({ ...PROPOSALS, mode: 'auto' }));
    expect(await preflight(FILE)).toBe(1);
  });
});

describe('runGate', () => {
  const item = (id: string, title: string) => ({ ...RULE_ITEM, id, title });
  /** Runs the gate on `items` with scripted answers; returns its summary, what it showed and the inbox. */
  async function gate(items: object[], answers: string[]) {
    const proposals = ProposalsFileSchema.parse({ ...PROPOSALS, items });
    const shown: string[] = [];
    const summary = await runGate({
      proposals,
      inbox: INBOX,
      date: '2026-12-13',
      ask: async () => answers.shift() ?? 'skip',
      show: (text) => shown.push(text),
    });
    return { summary, shown, inbox: await readFile(INBOX, 'utf8') };
  }

  it('shows each exact draft, asks until a typed word, and appends only the approved drafts', async () => {
    await writeFile(INBOX, 'existing\n');
    const items = [
      item('RP-01', 'One'),
      item('RP-02', 'Two'),
      item('RP-03', 'Three'),
    ];
    const run = { runId: 'r1', date: '2026-12-13' };
    const drafts = items.map((i) =>
      renderDraft(ProposalItemSchema.parse(i), run)
    );
    const result = await gate(items, ['yes', 'approve', 'reject', 'skip']);
    expect(result.summary).toBe(
      'approved 1, rejected 1, skipped 1; nothing else written'
    );
    expect(drafts.every((d) => result.shown.includes(d))).toBe(true);
    expect(result.inbox).toBe(
      `existing\n\n## retro 2026-12-13 r1\n\n${drafts[0]}`
    );
  });

  it('skips an approved title the inbox already holds, and then writes nothing', async () => {
    const before = `\`\`\`bash\ngh issue create --title "${RULE_ITEM.title}" --body "x"\n\`\`\`\n`;
    await writeFile(INBOX, before);
    const result = await gate([RULE_ITEM], ['approve']);
    expect(result.summary).toBe(
      'approved 0, rejected 0, skipped 1; nothing else written'
    );
    expect(result.inbox).toBe(before);
  });
});
