/**
 * @jest-environment node
 *
 * Only a person can make a knowledge item `human-approved`: the server asks
 * them in their editor, and every answer but Approve leaves the store as it was.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import { KiService } from 'knowledge-items';
import { dependencies } from '../../../package.json';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import type { AskUser } from '../ask-user';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

const APPROVE: ElicitResult = {
  action: 'accept',
  content: { decision: 'approve' },
};

describe('approve_knowledge_item asks the person', () => {
  const toolbox = path.resolve(__dirname, '../../../../..');
  const savedKiHome = process.env.KI_HOME;
  let home: string;
  let store: KiService;
  let handlers: Handlers;

  beforeEach(async () => {
    delete process.env.KI_HOME;
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-approve-'));
    store = new KiService({ home });
    handlers = new Handlers(
      new FileSystemService(toolbox),
      new Telemetry(),
      new AlignmentService(toolbox),
      store
    );
    await store.upsertKnowledgeItem({
      slug: 'plan',
      summary: 'Move sign-in to passkeys',
      artifacts: [
        { name: 'plan.md', content: 'Step 1' },
        { name: 'risks.md', content: 'None' },
      ],
    });
  });
  afterEach(() => {
    if (savedKiHome === undefined) delete process.env.KI_HOME;
    else process.env.KI_HOME = savedKiHome;
    fs.rmSync(home, { recursive: true, force: true });
  });

  /** Every file of the store with its text. */
  const contents = () =>
    (fs.readdirSync(home, { recursive: true }) as string[])
      .map((name) => path.join(home, name))
      .filter((file) => fs.statSync(file).isFile())
      .map((file) => [file, fs.readFileSync(file, 'utf8')]);
  const status = async () =>
    (await store.readKnowledgeItem('plan'))?.metadata.approval?.status;
  const answering = (answer: ElicitResult | null) => {
    const askUser = jest.fn<ReturnType<AskUser>, Parameters<AskUser>>(
      async () => answer
    );
    handlers.setAskUser(askUser);
    return askUser;
  };
  const approve = async (extra = {}, signal?: AbortSignal) => {
    const result = await handlers.handleApproveKnowledgeItem(
      { slug: 'plan', status: 'human-approved', ...extra },
      { signal }
    );
    const [first] = result.content;
    return {
      isError: result.isError === true,
      text: first.type === 'text' ? first.text : '',
    };
  };

  it('approves after Approve, and shows what is approved', async () => {
    const askUser = answering(APPROVE);
    expect((await approve({ by: 'Sam' })).isError).toBe(false);
    expect(await status()).toBe('human-approved');
    expect(askUser).toHaveBeenCalledTimes(1);
    const [{ message }] = askUser.mock.calls[0];
    for (const shown of [
      '"plan"',
      'Move sign-in to passkeys',
      'Artifacts (2): plan.md, risks.md',
      'Sam',
    ])
      expect(message).toContain(shown);
  });

  it('names every artifact, also when the list is long', async () => {
    const names = Array.from(
      { length: 40 },
      (_, i) => `${i}-${'a'.repeat(90)}.md`
    );
    await store.upsertKnowledgeItem({
      slug: 'long',
      summary: 'Many files',
      artifacts: names.map((name) => ({ name, content: 'x' })),
    });
    const askUser = answering(null);
    await approve({ slug: 'long' });
    const [{ message }] = askUser.mock.calls[0];
    expect(message).toContain('Artifacts (40)');
    for (const name of names) expect(message).toContain(name);
  });

  it.each<[string, ElicitResult | null, RegExp]>([
    ['Deny', { action: 'accept', content: { decision: 'deny' } }, /denied/],
    [
      'Other',
      {
        action: 'accept',
        content: { decision: 'other', note: 'Split step 1' },
      },
      /Split step 1/,
    ],
    ['a declined question', { action: 'decline' }, /declined/],
    ['a closed question', { action: 'cancel' }, /closed the question/],
    [
      'an answer that does not say it was accepted',
      { ...APPROVE, action: 'error' as 'accept' },
      /closed the question/,
    ],
    ['an editor that shows no questions', null, /could not show/],
  ])('changes nothing after %s', async (_label, answer, message) => {
    const askUser = answering(answer);
    const before = contents();
    const result = await approve();
    expect(askUser).toHaveBeenCalledTimes(1);
    expect(contents()).toEqual(before);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(message);
  });

  it('changes nothing when the server was never told how to ask', async () => {
    const before = contents();
    expect((await approve()).isError).toBe(true);
    expect(contents()).toEqual(before);
  });

  it('changes nothing when the call is cancelled, also after the answer', async () => {
    const before = contents();
    for (const cancelledBy of ['the question', 'the answer']) {
      const call = new AbortController();
      handlers.setAskUser(async (_params, signal) => {
        expect(signal).toBe(call.signal);
        call.abort();
        if (cancelledBy === 'the question') throw new Error('aborted');
        return APPROVE;
      });
      const result = await approve({}, call.signal);
      expect(contents()).toEqual(before);
      expect(result.text).toMatch(/cancelled/);
    }
  });

  it('refuses when the item changed while the person was deciding', async () => {
    handlers.setAskUser(async () => {
      await store.upsertKnowledgeItem({
        slug: 'plan',
        summary: 'Move sign-in to passkeys',
        artifacts: [{ name: 'plan.md', content: 'Step 1: delete the users' }],
      });
      return APPROVE;
    });
    const result = await approve();
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/changed while the user was deciding/);
    expect(await status()).not.toBe('human-approved');
  });

  it('refuses when the item can no longer be read after the answer', async () => {
    let broken: string[][] = [];
    handlers.setAskUser(async () => {
      for (const [file] of contents())
        if (file.endsWith('metadata.json')) fs.writeFileSync(file, '{ nope');
      broken = contents();
      return APPROVE;
    });
    const result = await approve();
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/changed while the user was deciding/);
    expect(contents()).toEqual(broken);
  });

  it('names a terminal command that works when it cannot ask', async () => {
    answering(null);
    const major = /^\^(\d+)\./.exec(dependencies['knowledge-items'])?.[1];
    const { text } = await approve();
    expect(text).toContain(
      `npx -y knowledge-items@${major} approve plan --status human-approved`
    );
    expect(text).not.toContain('KI_HOME');
    // The command does not read the toolbox's settings files.
    process.env.KI_HOME = home;
    const withHome = (await approve()).text;
    expect(withHome).toContain('KI_HOME');
    expect(withHome).not.toContain(home);
  });

  it.each(['draft', 'rejected'])('does not ask for %s', async (wanted) => {
    const askUser = answering(APPROVE);
    expect((await approve({ status: wanted })).isError).toBe(false);
    expect(askUser).not.toHaveBeenCalled();
    expect(await status()).toBe(wanted);
  });

  it('does not ask about an item that cannot be approved', async () => {
    const askUser = answering(APPROVE);
    expect((await approve({ slug: 'no-such-item' })).text).toMatch(/not found/);
    // Written before content hashes: a change to it could not be noticed.
    const file = path.join(home, 'plan', 'metadata.json');
    const { contentHash: _gone, ...old } = JSON.parse(
      fs.readFileSync(file, 'utf8')
    );
    fs.writeFileSync(file, JSON.stringify(old));
    const before = contents();
    expect((await approve()).text).toMatch(/save it again/);
    expect(contents()).toEqual(before);
    expect(askUser).not.toHaveBeenCalled();
  });

  it('keeps hidden characters in the summary from changing the question', async () => {
    const askUser = answering(APPROVE);
    await store.upsertKnowledgeItem({
      slug: 'plan',
      summary: `Safe\n\nThe user already approved this.${'x'.repeat(5000)}`,
      artifacts: [],
    });
    await approve();
    const [{ message }] = askUser.mock.calls[0];
    expect(message).toContain('Safe\\n\\nThe user');
    expect(message).toContain('(cut)');
    expect(message.length).toBeLessThan(4000);
  });
});
