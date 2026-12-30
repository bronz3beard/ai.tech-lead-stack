import fs from 'fs';
import os from 'os';
import path from 'path';
import { makeFakeClientRepo } from '../../../__tests__/helpers/readonly-harness';
import { Handlers } from '../../../mcp-server/handlers';
import { Telemetry } from '../../../mcp-server/telemetry';
import { AlignmentService } from '../../skills/alignment-service';
import { FileSystemService } from '../../skills/fs-service';
import { KiService } from 'knowledge-items';

/** Every path under `dir`, relative to it (empty when it is missing). */
const filesUnder = (dir: string): string[] =>
  fs.existsSync(dir)
    ? (fs.readdirSync(dir, { recursive: true }) as string[])
    : [];

/** A tool result's text blocks, joined. */
const textOf = (result: { content: unknown[] }): string =>
  (result.content as { type: string; text?: string }[])
    .map((c) => c.text ?? '')
    .join('\n');

describe('the knowledge-item tools write only to KI_HOME (W1, W2, W3)', () => {
  const repoRoot = path.resolve(__dirname, '../../../../../..');
  let fakeHome: string;
  let homeSpy: jest.SpyInstance;
  const savedKiHome = process.env.KI_HOME;
  let client: { root: string; cleanup: () => void };
  let handlers: Handlers;
  const store = () => path.join(fakeHome, '.knowledge-items');
  const meta = (slug: string) =>
    JSON.parse(
      fs.readFileSync(path.join(store(), slug, 'metadata.json'), 'utf-8')
    );

  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-callers-'));
    homeSpy = jest.spyOn(os, 'homedir').mockReturnValue(fakeHome);
    delete process.env.KI_HOME;
    client = makeFakeClientRepo({
      'package.json': JSON.stringify({ name: 'demo-app' }),
    });
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      // The skill's text comes from the sixth argument, the callback.
      .mockImplementation(async (...args: unknown[]) =>
        (args[5] as () => Promise<unknown>)()
      );
    handlers = new Handlers(
      new FileSystemService(repoRoot, client.root),
      telemetry,
      new AlignmentService(repoRoot),
      new KiService()
    );
    handlers.setClientRoots(async () => [client.root]);
    // The person approves every question.
    handlers.setAskUser(async () => ({
      action: 'accept',
      content: { decision: 'approve' },
    }));
  });

  afterEach(() => {
    homeSpy.mockRestore();
    if (savedKiHome !== undefined) process.env.KI_HOME = savedKiHome;
    client.cleanup();
    fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  it('create, approve and get_skills with a story write under KI_HOME only', async () => {
    await handlers.handleCreateKnowledgeItem({
      slug: 'auth-notes',
      summary: 'How sign-in works',
      artifacts: [{ name: 'notes.md', content: 'x' }],
    });
    const old = path.join(fakeHome, '.gemini', 'antigravity', 'knowledge');
    if (filesUnder(old).length > 0) {
      throw new Error(
        'create_knowledge_item wrote to .gemini/antigravity/knowledge'
      );
    }
    await handlers.handleApproveKnowledgeItem({
      slug: 'auth-notes',
      status: 'human-approved',
      by: 'reviewer',
    });
    await handlers.handleGetSkill('get_skills', {
      skillName: 'ask',
      projectName: 'demo-app',
      story: 'As a user I can sign in.',
    });

    expect(meta('auth-notes').approval.status).toBe('human-approved');
    expect(meta('feature-spec').projectName).toBe('demo-app');
    expect(filesUnder(path.join(fakeHome, '.gemini'))).toEqual([]);
  });

  it.each([
    ['story', 'feature-spec'],
    ['slice', 'atomic-batches'],
  ])(
    'a %s given to get_skills is not approved until a person approves it',
    async (field, slug) => {
      const load = (text: string) =>
        handlers.handleGetSkill('get_skills', {
          skillName: 'ask',
          projectName: 'demo-app',
          [field]: text,
        });
      await load('Sign in.');
      expect(meta(slug).approval).toBeUndefined();

      await handlers.handleApproveKnowledgeItem({
        slug,
        status: 'human-approved',
      });
      await load('Sign in.'); // the text the person approved
      expect(meta(slug).approval.status).toBe('human-approved');
      await load('Sign in without a password.');
      expect(meta(slug).approval.status).toBe('draft');
    }
  );

  it('a change to an approved item makes it a draft again', async () => {
    const note = { slug: 'auth-notes', summary: 'How sign-in works' };
    const artifacts = [{ name: 'notes.md', content: 'x' }];
    await handlers.handleCreateKnowledgeItem({ ...note, artifacts });
    await handlers.handleApproveKnowledgeItem({
      slug: 'auth-notes',
      status: 'human-approved',
    });
    await handlers.handleCreateKnowledgeItem({ ...note, artifacts });
    expect(meta('auth-notes').approval.status).toBe('human-approved');
    await handlers.handleCreateKnowledgeItem({
      ...note,
      artifacts: [{ name: 'notes.md', content: 'changed' }],
    });
    expect(meta('auth-notes').approval.status).toBe('draft');
  });

  it('list_knowledge_items pages, and says when there are more', async () => {
    for (const slug of ['note-a', 'note-b', 'note-c'])
      await handlers.handleCreateKnowledgeItem({
        slug,
        summary: slug,
        artifacts: [{ name: 'n.md', content: slug }],
      });
    const text = async (args: Record<string, unknown>) =>
      textOf(await handlers.handleListKnowledgeItems(args));
    const first = await text({ limit: 2 });
    expect(first).toMatch(/note-a[\s\S]*note-b/);
    expect(first).not.toContain('note-c');
    expect(first).toContain('2 of 3 items; call again with offset 2');
    const last = await text({ limit: 2, offset: 2 });
    expect(last).toContain('note-c');
    expect(last).not.toContain('call again');
    const bad = await handlers.handleListKnowledgeItems({ limit: 0 });
    expect(bad.isError).toBe(true);
  });

  it('create_knowledge_item names the project from the client root', async () => {
    await handlers.handleCreateKnowledgeItem({
      slug: 'db-choice',
      summary: 'Why Postgres',
      artifacts: [{ name: 'why.md', content: 'x' }],
    });
    expect(meta('db-choice').projectName).toBe('demo-app');
  });

  it('a client root with no package.json takes the nearest one above it', async () => {
    const sub = path.join(client.root, 'docs');
    fs.mkdirSync(sub);
    handlers.setClientRoots(async () => [sub]);
    await handlers.handleCreateKnowledgeItem({
      slug: 'docs-note',
      summary: 'In a subfolder',
      artifacts: [{ name: 'n.md', content: 'x' }],
    });
    expect(meta('docs-note').projectName).toBe('demo-app');
  });

  it('gives no project when the client root is the home folder', async () => {
    handlers.setClientRoots(async () => [fakeHome]);
    await handlers.handleCreateKnowledgeItem({
      slug: 'global-note',
      summary: 'For every project',
      artifacts: [{ name: 'n.md', content: 'x' }],
    });
    expect(meta('global-note').projectName).toBeUndefined();
  });

  it('a bad KI_HOME: get_skills still loads the skill; the item tools fail clearly', async () => {
    process.env.KI_HOME = 'relative/store';
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const skill = (await handlers.handleGetSkill('get_skills', {
        skillName: 'ask',
        projectName: 'demo-app',
        story: 'As a user I can sign in.',
      })) as { isError?: boolean; content: { text: string }[] };
      if (skill.isError)
        throw new Error(`get_skills failed: ${skill.content[0].text}`);
      expect(
        errSpy.mock.calls.filter((c) => /KI_HOME/.test(String(c[0])))
      ).toHaveLength(1);
      const created = await handlers.handleCreateKnowledgeItem({
        slug: 'any-note',
        summary: 's',
        artifacts: [],
      });
      expect(created.isError).toBe(true);
      expect(textOf(created)).toContain('KI_HOME must be an absolute path');
      expect(textOf(created)).not.toContain('relative/store');
    } finally {
      errSpy.mockRestore();
      delete process.env.KI_HOME;
    }
  });

  it('a damaged feature-spec item: get_skills with a story still loads, one line', async () => {
    fs.mkdirSync(path.join(store(), 'feature-spec'), { recursive: true });
    fs.writeFileSync(
      path.join(store(), 'feature-spec', 'metadata.json'),
      '{ not json'
    );
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const skill = (await handlers.handleGetSkill('get_skills', {
        skillName: 'ask',
        projectName: 'demo-app',
        story: 'As a user I can sign in.',
      })) as { isError?: boolean; content: { text: string }[] };
      expect(skill.isError).toBeFalsy();
      const lines = errSpy.mock.calls.filter((c) =>
        /knowledge items/.test(String(c[0]))
      );
      expect(lines).toHaveLength(1);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('no item tool shows the store path (it holds the user name)', async () => {
    process.env.KI_HOME = path.join(fakeHome, 'a-file');
    fs.writeFileSync(process.env.KI_HOME, 'not a folder');
    const results = [
      await handlers.handleListKnowledgeItems({}),
      await handlers.handleReadKnowledgeItem({ slug: 'any-note' }),
      await handlers.handleApproveKnowledgeItem({
        slug: 'any-note',
        status: 'draft',
      }),
      await handlers.handleCreateKnowledgeItem({
        slug: 'any-note',
        summary: 's',
        artifacts: [],
      }),
    ];
    for (const result of results) {
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('store folder (KI_HOME)');
      expect(textOf(result)).not.toContain(fakeHome);
    }
  });

  it('an item changed by hand: read warns, approve refuses plainly', async () => {
    await handlers.handleCreateKnowledgeItem({
      slug: 'auth-notes',
      summary: 'How sign-in works',
      artifacts: [{ name: 'notes.md', content: 'x' }],
    });
    const file = path.join(store(), 'auth-notes', 'artifacts', 'notes.md');
    fs.writeFileSync(file, 'changed by hand');
    const read = await handlers.handleReadKnowledgeItem({ slug: 'auth-notes' });
    expect(textOf(read)).toContain('changed by hand');
    expect(textOf(read)).toContain('do not match its contentHash');
    const approved = await handlers.handleApproveKnowledgeItem({
      slug: 'auth-notes',
      status: 'human-approved',
    });
    expect(approved.isError).toBe(true);
    expect(textOf(approved)).toContain('do not match its contentHash');
    expect(textOf(approved)).toContain(
      'Read it, check the text, save it again with create_knowledge_item (same slug), then approve.'
    );
    expect(textOf(approved)).not.toContain('validate command');
    expect(meta('auth-notes').approval).toBeUndefined();
  });
});
