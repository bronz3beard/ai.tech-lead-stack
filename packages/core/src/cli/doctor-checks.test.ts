import {
  type EditorFilesState,
  checkAnyEditor,
  checkCopies,
  checkProjectLink,
  checkUpgradeNote,
  checkMetrics,
  checkEditor,
  checkFeatures,
  checkGuard,
  checkHooks,
  checkKnowledgeEditors,
  checkKnowledgeItems,
  checkNode,
  checkRtk,
  checkSettingsFile,
  findToolboxEntries,
  formatReport,
  hasFailure,
  versionAtLeast,
} from './doctor-checks';

const claude = {
  id: 'claude-code-mcp',
  label: 'Claude Code',
  path: '~/.claude.json',
};

describe('checkNode', () => {
  it.each(['v26.0.0', 'v26.8.2', 'v27.1.0'])('accepts %s', (v) => {
    expect(checkNode(v).status).toBe('ok');
  });

  it.each(['v25.9.0', 'v24.0.0', 'v22.5.0'])(
    'fails %s with an install link',
    (v) => {
      const check = checkNode(v);
      expect(check.status).toBe('fail');
      expect(check.fix).toContain('nodejs.org');
    }
  );
});

describe('findToolboxEntries', () => {
  it('finds a direct npx entry', () => {
    const config = {
      mcpServers: {
        'tech-lead-stack': {
          command: 'npx',
          args: ['-y', 'tech-lead-stack@1'],
        },
      },
    };
    expect(findToolboxEntries(config)).toEqual([
      {
        name: 'tech-lead-stack',
        via: 'direct',
        settings: [],
        from: 'npm',
        serves: 'all',
      },
    ]);
  });

  it('finds a clone entry under any name by its server file', () => {
    const config = {
      mcpServers: {
        tls: {
          command: 'node',
          args: ['/home/me/code/tls/dist/mcp-server.mjs'],
        },
      },
    };
    expect(findToolboxEntries(config)[0]).toMatchObject({
      name: 'tls',
      via: 'direct',
      from: 'folder',
    });
    expect(checkEditor(claude, { state: 'read', config })?.title).toContain(
      'from a downloaded folder'
    );
  });

  it('finds the toolbox behind a gateway and reports setting names, not values', () => {
    const config = {
      mcpServers: {
        'my-gate': {
          command: 'my-gate',
          args: ['mcp'],
          env: {
            ANTHROPIC_API_KEY: 'sk-secret',
            DOWNSTREAM_MCP: JSON.stringify({
              command: 'npx',
              args: ['-y', 'tech-lead-stack@1'],
              env: { TECH_LEAD_STACK_URL: 'https://dash.example' },
            }),
          },
        },
      },
    };
    const [entry] = findToolboxEntries(config);
    expect(entry).toEqual({
      name: 'my-gate',
      via: 'gateway',
      settings: ['ANTHROPIC_API_KEY', 'TECH_LEAD_STACK_URL'],
      from: 'npm',
      serves: 'all',
    });
    expect(JSON.stringify(entry)).not.toContain('sk-secret');
  });

  it('ignores unrelated servers and malformed configs', () => {
    expect(
      findToolboxEntries({ mcpServers: { github: { command: 'gh-mcp' } } })
    ).toEqual([]);
    expect(findToolboxEntries(null)).toEqual([]);
    expect(findToolboxEntries({ mcpServers: 'nope' })).toEqual([]);
  });
});

describe('checkEditor', () => {
  it('says nothing about an editor that is not installed', () => {
    expect(checkEditor(claude, { state: 'missing' })).toBeNull();
  });

  it('points an installed editor without the toolbox at init', () => {
    const check = checkEditor(claude, {
      state: 'read',
      config: { mcpServers: {} },
    });
    expect(check).toMatchObject({ status: 'info' });
    expect(check?.fix).toContain('init');
  });

  const gateway = {
    command: 'my-gate',
    env: {
      DOWNSTREAM_MCP: '{"command":"npx","args":["-y","tech-lead-stack"]}',
    },
  };
  const promptsEntry = {
    command: 'npx',
    args: ['-y', 'tech-lead-stack'],
    env: { TLS_SERVE: 'prompts' },
  };

  it('does not count a prompts-only entry beside a gateway as a second connection', () => {
    const check = checkEditor(claude, {
      state: 'read',
      config: { mcpServers: { 'my-gate': gateway, tls: promptsEntry } },
    });
    expect(check).toMatchObject({ status: 'ok' });
    expect(check?.title).toContain('slash commands from "tls"');
  });

  it('warns when only the prompts-only entry is set up, pointing at the gateway', () => {
    const check = checkEditor(claude, {
      state: 'read',
      config: { mcpServers: { tls: promptsEntry } },
    });
    expect(check).toMatchObject({ status: 'warn' });
    // `init --behind-gateway` wrote it: plain init would add a second tools entry.
    expect(check?.fix).toContain('npx -y tech-lead-stack@latest mcp-entry');
    expect(check?.fix).toContain('docs/mcp-proxy-setup.md');
    expect(check?.fix).not.toMatch(/init(?! --behind-gateway)/);
  });

  it('warns when the toolbox is connected both directly and through a gateway', () => {
    const config = {
      mcpServers: {
        'tech-lead-stack': { command: 'npx', args: ['-y', 'tech-lead-stack'] },
        'my-gate': {
          command: 'my-gate',
          env: {
            DOWNSTREAM_MCP: '{"command":"npx","args":["-y","tech-lead-stack"]}',
          },
        },
      },
    };
    expect(checkEditor(claude, { state: 'read', config })?.status).toBe('warn');
  });

  it('warns about a config file that is not valid JSON', () => {
    expect(checkEditor(claude, { state: 'unreadable' })?.status).toBe('warn');
  });
});

describe('checkAnyEditor', () => {
  it('warns only when no editor was found at all', () => {
    expect(checkAnyEditor([null, null])?.status).toBe('warn');
    expect(
      checkAnyEditor([null, { id: 'x', status: 'info', title: 'x' }])
    ).toBeNull();
  });
});

describe('checkFeatures', () => {
  const byId = (env: Record<string, string>) =>
    Object.fromEntries(checkFeatures(env).map((c) => [c.id, c.status]));

  it('turns on the two-model loop only with both keys', () => {
    expect(byId({ ANTHROPIC_API_KEY: 'a' })['tier-byo']).toBe('info');
    expect(
      byId({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g' })['tier-byo']
    ).toBe('ok');
    expect(
      byId({ ANTHROPIC_API_KEY: 'a', GOOGLE_GENERATIVE_AI_API_KEY: 'g' })[
        'tier-byo'
      ]
    ).toBe('ok');
  });

  it('treats blank values as not set', () => {
    expect(
      byId({ ANTHROPIC_API_KEY: ' ', GEMINI_API_KEY: 'g' })['tier-byo']
    ).toBe('info');
  });

  it('turns on the local tier only with an endpoint and a model name', () => {
    expect(
      byId({ LOCAL_MODEL_ENDPOINT: 'http://localhost:11434/v1' })['tier-local']
    ).toBe('info');
    expect(
      byId({
        LOCAL_MODEL_ENDPOINT: 'http://localhost:11434/v1',
        LOCAL_MODEL_NAME: 'qwen',
      })['tier-local']
    ).toBe('ok');
  });
});

describe('checkMetrics', () => {
  it.each([
    [
      { state: 'off', reason: 'TECH_LEAD_STACK_URL is not set' } as const,
      'info',
    ],
    [
      {
        state: 'refused',
        reason: 'the token lacks the scope',
        waiting: 0,
      } as const,
      'fail',
    ],
    [
      {
        state: 'ready',
        host: 'dash.example',
        waiting: 0,
        lastStored: null,
      } as const,
      'ok',
    ],
  ])('maps %o to %s', (metrics, status) => {
    expect(checkMetrics(metrics).status).toBe(status);
  });

  it('says when an event last arrived and how many wait', () => {
    const lastStored = new Date('2026-12-24T10:00:00Z');
    const ready = { state: 'ready', host: 'm.example' } as const;

    const flowing = checkMetrics({ ...ready, waiting: 1, lastStored }).title;
    expect(flowing).toContain(
      `last event stored ${lastStored.toLocaleString()}`
    );
    expect(flowing).toContain('1 event waiting to be sent');

    const fresh = checkMetrics({ ...ready, waiting: 0, lastStored: null });
    expect(fresh.title).toContain('no event stored from this computer yet');
    expect(fresh.title).not.toContain('waiting');
  });

  it('says that events are kept while the server refuses them', () => {
    const { title } = checkMetrics({
      state: 'refused',
      reason: 'the token expired',
      waiting: 3,
    });
    expect(title).toContain('3 events kept on this computer');
  });

  it('points at the URL and an agent token', () => {
    const { title, fix } = checkMetrics({
      state: 'off',
      reason: 'TECH_LEAD_API_KEY is not set',
    });
    expect(title).toContain('TECH_LEAD_API_KEY is not set');
    expect(fix).toContain('TECH_LEAD_STACK_URL');
    expect(fix).toContain('agent token');
  });
});

describe('checkSettingsFile', () => {
  it('fails for a file that is there and cannot be read', () => {
    const file = { path: '/h/.env', exists: true, othersCanRead: false };
    const unreadable = 'The settings file /h/.env could not be read (EISDIR).';

    expect(checkSettingsFile({ ...file, unreadable })).toEqual({
      id: 'settings-file',
      status: 'fail',
      title: 'Settings file: /h/.env could not be read (EISDIR)',
      fix: 'No setting in it is used until this is fixed. Make it a plain file you can read, or remove it and run: npx -y tech-lead-stack@latest init',
    });
  });

  it('warns when other users can read a file that may hold keys', () => {
    const check = checkSettingsFile({
      path: '/h/.tech-lead-stack/.env',
      exists: true,
      othersCanRead: true,
    });
    expect(check.status).toBe('warn');
    expect(check.fix).toContain('chmod 600');
  });
});

describe('versionAtLeast', () => {
  it.each([
    ['0.50.0', 'v0.50.0', true],
    ['0.51.0', 'v0.50.0', true],
    ['1.0', 'v0.50.0', true],
    ['0.43.0', 'v0.50.0', false],
    ['0.50', 'v0.50.1', false],
  ])('%s >= %s is %s', (a, b, expected) => {
    expect(versionAtLeast(a, b)).toBe(expected);
  });
});

describe('checkRtk', () => {
  it('offers RTK when it is missing, flags an old one, and accepts the pinned one', () => {
    expect(checkRtk({ installed: null, pinned: 'v0.50.0' }).status).toBe(
      'info'
    );
    expect(checkRtk({ installed: '0.43.0', pinned: 'v0.50.0' })).toMatchObject({
      status: 'warn',
      title: expect.stringContaining('older'),
    });
    expect(checkRtk({ installed: '0.50.0', pinned: 'v0.50.0' }).status).toBe(
      'ok'
    );
  });
});

describe('formatReport and hasFailure', () => {
  it('shows fixes for problems only and counts what needs fixing', () => {
    const checks = [
      { id: 'a', status: 'ok' as const, title: 'fine', fix: 'hidden' },
      { id: 'b', status: 'fail' as const, title: 'broken', fix: 'do this' },
    ];
    const report = formatReport('1.2.3', checks);
    expect(report).toContain('v1.2.3');
    expect(report).toContain('→ do this');
    expect(report).not.toContain('hidden');
    expect(report).toContain('1 thing(s) to fix');
    expect(hasFailure(checks)).toBe(true);
  });
});

describe('checkProjectLink (a project .ai folder linked to the toolbox)', () => {
  it('says nothing when .ai is the project’s own folder', () => {
    expect(checkProjectLink(null)).toBeNull();
  });

  it('warns that skill files can be read through the link, with the fix', () => {
    const check = checkProjectLink('/clones/tls/.ai');
    expect(check?.status).toBe('warn');
    expect(check?.title).toContain('/clones/tls/.ai');
    expect(check?.fix).toMatch(/install\.sh --link/);
  });
});

describe('checkUpgradeNote (the move to the Developer pack, until it is shown)', () => {
  it('says nothing without a note, or once the note was shown', () => {
    expect(checkUpgradeNote(null)).toBeNull();
  });

  it('says what was removed and kept, and how to add a pack', () => {
    const check = checkUpgradeNote({
      removed: ['/h/a.md', '/h/b.md'],
      kept: ['/h/c.md'],
    });
    expect(check?.status).toBe('info');
    expect(check?.title).toMatch(/Developer pack.*2 files removed.*1 kept/);
    expect(check?.fix).toMatch(/--design.*--pm.*--hr/);
    expect(checkUpgradeNote({ removed: [], kept: [] })?.title).toBe(
      'This install is now the Developer pack'
    );
  });
});

describe('checkCopies (editor files and their automatic refresh)', () => {
  const kept: EditorFilesState = {
    installed: '2.2.0',
    running: '2.2.0',
    recorded: true,
    packsRecorded: true,
    adoption: null,
    autoRefresh: true,
    lastRefresh: { at: '2026-10-09T10:00:00Z', error: null, kept: [] },
    stuckLock: null,
  };

  it('says nothing when nothing was installed', () => {
    expect(
      checkCopies({ ...kept, installed: null, recorded: false })
    ).toBeNull();
  });

  it('reports files kept current automatically', () => {
    const check = checkCopies(kept);
    expect(check?.status).toBe('ok');
    expect(check?.title).toMatch(/kept current automatically \(v2\.2\.0\)/);
  });

  it('names files left alone because the user changed them', () => {
    const check = checkCopies({
      ...kept,
      lastRefresh: {
        ...kept.lastRefresh!,
        kept: ['/h/.claude/commands/tls/ask.md'],
      },
    });
    expect(check?.status).toBe('info');
    expect(check?.title).toContain('ask.md');
  });

  it('turns a failed refresh into a warning with a fix', () => {
    const check = checkCopies({
      ...kept,
      lastRefresh: { ...kept.lastRefresh!, error: 'planning: EACCES' },
    });
    expect(check?.status).toBe('warn');
    expect(check?.title).toContain('EACCES');
    expect(check?.fix).toMatch(/new session/);
  });

  it('flags a lock held by a live process for too long', () => {
    const check = checkCopies({
      ...kept,
      stuckLock: { pid: 42, at: '2026-10-09T09:00:00Z' },
    });
    expect(check?.status).toBe('warn');
    expect(check?.title).toContain('process 42');
  });

  it('tells an older install apart: adoptable or not, with the reason', () => {
    const legacy = {
      ...kept,
      installed: '1.1.0',
      recorded: false,
      lastRefresh: null,
    };
    expect(checkCopies({ ...legacy, adoption: { ok: true } })?.status).toBe(
      'info'
    );
    const blocked = checkCopies({
      ...legacy,
      adoption: { ok: false, reason: 'the commands name 2 different servers' },
    });
    expect(blocked?.status).toBe('warn');
    expect(blocked?.title).toContain('2 different servers');
    expect(blocked?.fix).toMatch(/init/);
  });

  it('says when the automatic refresh is turned off', () => {
    expect(checkCopies({ ...kept, autoRefresh: false })?.title).toContain(
      'TLS_AUTO_REFRESH=0'
    );
    const stale = checkCopies({
      ...kept,
      autoRefresh: false,
      installed: '2.1.0',
    });
    expect(stale?.status).toBe('warn');
    expect(stale?.fix).toMatch(/init/);
  });

  it('says the move to the Developer pack is pending while refresh is off', () => {
    const check = checkCopies({
      ...kept,
      autoRefresh: false,
      packsRecorded: false,
    });
    expect(check?.status).toBe('warn');
    expect(check?.title).toMatch(/Developer pack is pending/);
    expect(check?.fix).toMatch(/init.*--pm/);
    expect(checkCopies({ ...kept, packsRecorded: false })?.title).toMatch(
      /kept current automatically/
    );
  });
});

describe('checkHooks', () => {
  const cursor = {
    editor: 'cursor',
    label: 'Cursor',
    installed: true,
    hooksOnly: false,
    adapter: true,
  };

  it('offers the fix only while the read guard is missing', () => {
    expect(checkHooks({ ...cursor, present: false })).toMatchObject({
      status: 'info',
      title: 'Cursor: read guard not installed',
      fix: expect.stringContaining('init'),
    });
    expect(checkHooks({ ...cursor, present: true })).toEqual({
      id: 'cursor-hooks',
      status: 'ok',
      title: 'Cursor: read guard installed',
    });
  });
});

describe('checkGuard', () => {
  const sound = {
    used: true,
    present: true,
    current: true,
    node: '/usr/local/bin/node',
    nodeFound: true,
    smoke: null,
  };

  it('says nothing when no editor runs the read guard', () => {
    expect(checkGuard({ ...sound, used: false, present: false })).toBeNull();
  });

  it('passes a guard that is in place, current and answering', () => {
    expect(checkGuard(sound)).toEqual({
      id: 'read-guard',
      status: 'ok',
      title: 'Read guard: in place and answering',
    });
  });

  it('reports a missing node path with the command that fixes it', () => {
    const check = checkGuard({ ...sound, nodeFound: false });
    expect(check).toMatchObject({ status: 'fail', fix: expect.any(String) });
    expect(check?.title).toContain('/usr/local/bin/node');
    expect(check?.title).toContain('Cursor');
    expect(check?.fix).toMatch(/tech-lead-stack@latest init$/);
  });

  it.each([
    [{ present: false }, 'fail', 'script is missing'],
    [{ node: null, nodeFound: false }, 'fail', 'not recorded'],
    [{ smoke: 'exit 1' }, 'fail', 'test call failed (exit 1)'],
    [{ current: false }, 'warn', 'another release'],
  ])('%j is a %s', (change, status, words) => {
    const check = checkGuard({ ...sound, ...change });
    expect(check).toMatchObject({ status, fix: expect.any(String) });
    expect(check?.title).toContain(words);
  });

  it('does not send a user with an old script to init, which leaves it', () => {
    const check = checkGuard({ ...sound, current: false });
    expect(check?.fix).toMatch(/^Restart your editor/);
    expect(check?.fix).not.toContain('init');
  });
});

describe('checkKnowledgeItems (old items copied into the store)', () => {
  const store = '/home/u/.knowledge-items';
  it('names each slug kept in both places because they differ', () => {
    const check = checkKnowledgeItems({
      store,
      copied: 0,
      incomplete: 0,
      differ: ['auth-notes', 'db-choice'],
    });
    expect(check?.status).toBe('warn');
    expect(check?.title).toContain('auth-notes, db-choice');
    expect(check?.fix).toContain(store);
  });

  it('reports a copy, and says nothing when there was nothing to copy', () => {
    const copied = { store, copied: 3, incomplete: 1, differ: [] };
    expect(checkKnowledgeItems(copied)?.status).toBe('ok');
    expect(checkKnowledgeItems({ ...copied, copied: 0 })).toBeNull();
  });

  it('warns when the copy failed', () => {
    const check = checkKnowledgeItems({ error: 'KI_HOME must be absolute' });
    expect(check?.status).toBe('warn');
    expect(check?.title).toContain('KI_HOME must be absolute');
  });
});

describe('checkKnowledgeEditors (which agents can add knowledge items)', () => {
  const add = 'codex mcp add knowledge-items -- node /path/x.js';
  const codex = (servers: Record<string, string>) => ({
    label: 'Codex',
    config: { servers },
    add,
  });

  it('names an editor with no knowledge-items or tls entry, with the command', () => {
    const [check] = checkKnowledgeEditors([
      codex({ github: '{"command":"gh"}' }),
    ]);
    if (!check?.title.includes('Codex')) {
      throw new Error(
        'doctor did not report codex without a knowledge-items entry'
      );
    }
    expect(check.status).toBe('info');
    expect(check.fix).toContain(add);
  });

  it('says nothing for an editor with either entry, or one not installed', () => {
    expect(
      checkKnowledgeEditors([
        codex({ 'knowledge-items': '{"command":"node"}' }),
        codex({ tls: '{"args":["/x/dist/mcp-server.mjs"]}' }),
        { label: 'Gemini CLI', config: null, add },
      ])
    ).toEqual([]);
  });

  it('warns when the config cannot be read', () => {
    const [check] = checkKnowledgeEditors([
      { label: 'Gemini CLI', config: 'unreadable', add },
    ]);
    expect(check.status).toBe('warn');
  });
});
