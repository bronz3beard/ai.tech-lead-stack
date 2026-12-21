import {
  type EditorState,
  type PlanOptions,
  commandServer,
  describeChange,
  freeGateways,
  planEditors,
  toolboxServer,
} from './init-plan';
import {
  SETTINGS_TEMPLATE,
  SETTING_QUESTIONS,
  assignedNames,
  withSettings,
} from './settings-file';

const npx = { command: 'npx', args: ['-y', 'tech-lead-stack@1'] };
const auto: PlanOptions = {
  editors: 'auto',
  gateway: 'auto',
  server: npx,
  fromClone: false,
};

function editor(overrides: Partial<EditorState>): EditorState {
  return {
    id: 'claude-code-mcp',
    editor: 'claude-code',
    label: 'Claude Code',
    path: '/home/me/.claude.json',
    kind: 'mcp-entry',
    installed: true,
    config: { state: 'missing' },
    ...overrides,
  };
}

const withServers = (mcpServers: object): EditorState['config'] => ({
  state: 'read',
  config: { mcpServers },
});

describe('planEditors', () => {
  it('adds the toolbox to an installed editor with nothing configured', () => {
    const [change] = planEditors([editor({})], auto);
    expect(change).toMatchObject({
      action: 'add',
      name: 'tls',
      server: npx,
    });
  });

  it('skips editors that are not installed, unless named with --ide', () => {
    const cursor = editor({ editor: 'cursor', installed: false });
    expect(planEditors([cursor], auto)).toEqual([]);
    expect(
      planEditors([cursor], { ...auto, editors: ['cursor'] })[0].action
    ).toBe('add');
  });

  it('never replaces an existing connection, including a clone setup', () => {
    const clone = withServers({
      'tech-lead-stack': {
        command: 'npm',
        args: ['--prefix', '/code/tls', 'run', 'mcp:start'],
      },
    });
    const [change] = planEditors(
      [editor({ editor: 'cursor', config: clone })],
      auto
    );
    expect(change).toMatchObject({
      action: 'keep',
      reason: expect.stringContaining('already connected'),
    });
  });

  it('puts the toolbox behind a free slm-gate instead of adding a second server', () => {
    const config = withServers({
      'slm-gate': { command: 'slm-gate', args: ['mcp'], env: {} },
    });
    const [change] = planEditors([editor({ config })], auto);
    expect(change).toEqual(
      expect.objectContaining({
        action: 'behind-gateway',
        gateway: 'slm-gate',
        env: { DOWNSTREAM_MCP: JSON.stringify(npx), TLS_ADAPTER: 'on' },
      })
    );
  });

  it('adds its own server when --gateway none is given', () => {
    const config = withServers({
      'slm-gate': { command: 'slm-gate', args: ['mcp'] },
    });
    expect(
      planEditors([editor({ config })], { ...auto, gateway: 'none' })[0].action
    ).toBe('add');
  });

  describe('slash commands as MCP prompts (Claude Code)', () => {
    const gatewayWith = (downstream: object | string) => ({
      command: 'slm-gate',
      env: {
        DOWNSTREAM_MCP:
          typeof downstream === 'string'
            ? downstream
            : JSON.stringify(downstream),
      },
    });

    it('renames an entry still called tech-lead-stack, keeping its settings', () => {
      const clone = withServers({
        'tech-lead-stack': { command: 'npm', args: ['run', 'mcp:start'] },
      });
      const changes = planEditors([editor({ config: clone })], auto);
      expect(changes[0]).toMatchObject({
        action: 'rename',
        from: 'tech-lead-stack',
        to: 'tls',
      });
      expect(describeChange(changes[0])).toContain('/tls:<skill>');
      expect(commandServer(changes)).toBeNull();
    });

    it('writes no command files for a new direct install: its prompts are the commands', () => {
      expect(commandServer(planEditors([editor({})], auto))).toBeNull();
    });

    it('adds a prompts-only entry when it puts the toolbox behind a gateway', () => {
      const config = withServers({
        'slm-gate': { command: 'slm-gate', env: {} },
      });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toMatchObject({
        action: 'behind-gateway',
        gateway: 'slm-gate',
        prompts: {
          name: 'tls',
          server: { ...npx, env: { TLS_SERVE: 'prompts' } },
        },
      });
      expect(commandServer(changes)).toBeNull();
    });

    it('adds no prompts entry for an editor without prompt commands', () => {
      const config = withServers({
        'slm-gate': { command: 'slm-gate', env: {} },
      });
      const [change] = planEditors(
        [editor({ editor: 'cursor', config })],
        auto
      );
      expect(change).toMatchObject({ action: 'behind-gateway' });
      expect(change).not.toHaveProperty('prompts');
    });

    it("adds a prompts-only entry beside an existing gateway, starting the gateway's toolbox", () => {
      const downstream = {
        command: 'node',
        args: ['/code/tls/dist/mcp-server.mjs'],
        env: { TECH_LEAD_STACK_URL: 'https://dash.example' },
      };
      const config = withServers({ 'slm-gate': gatewayWith(downstream) });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toEqual(
        expect.objectContaining({
          action: 'prompts-entry',
          gateway: 'slm-gate',
          name: 'tls',
          server: {
            ...downstream,
            env: { ...downstream.env, TLS_SERVE: 'prompts' },
          },
        })
      );
      expect(describeChange(changes[0])).toContain(
        '"slm-gate" keeps serving the tools'
      );
      expect(commandServer(changes)).toBeNull();
    });

    it('keeps an existing prompts-only entry and writes no command files', () => {
      const config = withServers({
        'slm-gate': gatewayWith({
          command: 'npx',
          args: ['-y', 'tech-lead-stack'],
        }),
        tls: {
          command: 'npx',
          args: ['-y', 'tech-lead-stack'],
          env: { TLS_SERVE: 'prompts' },
        },
      });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toMatchObject({
        action: 'keep',
        promptCommands: true,
      });
      expect(commandServer(changes)).toBeNull();
    });

    it('keeps the command files when the gateway reaches the toolbox by URL', () => {
      const config = withServers({
        'slm-gate': gatewayWith(
          '{"url":"https://tech-lead-stack.example/mcp"}'
        ),
      });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toMatchObject({
        action: 'keep',
        connectedAs: 'slm-gate',
      });
      expect(commandServer(changes)).toBe('slm-gate');
    });

    it('never takes over a different server already named tls', () => {
      const other = { tls: { command: 'some-other-mcp' } };
      const [fresh] = planEditors(
        [editor({ config: withServers(other) })],
        auto
      );
      expect(fresh).toMatchObject({ action: 'keep' });
      expect(describeChange(fresh)).toContain('already named "tls"');

      const legacy = withServers({
        ...other,
        'tech-lead-stack': { command: 'npx', args: ['-y', 'tech-lead-stack'] },
      });
      const [kept] = planEditors([editor({ config: legacy })], auto);
      expect(kept).toMatchObject({
        action: 'keep',
        connectedAs: 'tech-lead-stack',
      });
    });
  });

  describe('run from a clone', () => {
    const cloneFile = '/code/tls/packages/core/dist/mcp-server.mjs';
    const clone = toolboxServer({ version: '2.7.0', cloneEntry: cloneFile });
    const fromClone: PlanOptions = { ...auto, server: clone, fromClone: true };
    const npmLatest = {
      command: 'npx',
      args: ['-y', 'tech-lead-stack@latest'],
    };
    const gatewayWith = (downstream: object) => ({
      command: 'slm-gate',
      env: { DOWNSTREAM_MCP: JSON.stringify(downstream) },
    });

    it('starts the clone, not npx, and npx only without one', () => {
      expect(clone).toEqual({ command: 'node', args: [cloneFile] });
      expect(toolboxServer({ version: '2.7.0', cloneEntry: null })).toEqual({
        command: 'npx',
        args: ['-y', 'tech-lead-stack@2'],
      });
      const [change] = planEditors([editor({})], fromClone);
      expect(change).toMatchObject({
        action: 'add',
        name: 'tls',
        server: clone,
      });
    });

    it("moves a gateway's npm toolbox onto the clone, keeping every other setting", () => {
      const gateway = {
        command: 'node',
        args: ['/code/slm-gate/index.js'],
        env: {
          TLS_ADAPTER: 'on',
          CLOUD_API_KEY: 'kept',
          DOWNSTREAM_MCP: JSON.stringify({ ...npmLatest, env: { A: '1' } }),
        },
      };
      const changes = planEditors(
        [editor({ config: withServers({ 'slm-gate': gateway }) })],
        fromClone
      );
      const [change] = changes;
      expect(change).toMatchObject({
        action: 'use-clone',
        servers: [
          {
            name: 'slm-gate',
            server: {
              ...gateway,
              env: {
                ...gateway.env,
                DOWNSTREAM_MCP: JSON.stringify({ ...clone, env: { A: '1' } }),
              },
            },
          },
        ],
        prompts: {
          name: 'tls',
          server: { ...clone, env: { TLS_SERVE: 'prompts' } },
        },
      });
      expect(describeChange(change)).toContain(
        `from this clone (${cloneFile}) instead of npm, in "slm-gate"`
      );
      expect(commandServer(changes)).toBeNull();
    });

    it('moves an npm prompts entry too, and adds no second one', () => {
      const config = withServers({
        'slm-gate': gatewayWith(npmLatest),
        tls: { ...npmLatest, env: { TLS_SERVE: 'prompts' } },
      });
      const [change] = planEditors([editor({ config })], fromClone);
      expect(change).toMatchObject({
        action: 'use-clone',
        promptCommands: true,
      });
      if (change.action !== 'use-clone') throw new Error(change.action);
      expect(change.servers.map((s) => s.name)).toEqual(['slm-gate', 'tls']);
      expect(change.servers[1].server).toEqual({
        ...clone,
        env: { TLS_SERVE: 'prompts' },
      });
      expect(change.prompts).toBeUndefined();
    });

    it('leaves a toolbox that already starts from a folder alone', () => {
      const config = withServers({
        'slm-gate': gatewayWith({
          command: 'node',
          args: ['/elsewhere/mcp-server.mjs'],
        }),
        tls: {
          command: 'node',
          args: ['/elsewhere/mcp-server.mjs'],
          env: { TLS_SERVE: 'prompts' },
        },
      });
      const [change] = planEditors([editor({ config })], fromClone);
      expect(change).toMatchObject({ action: 'keep', promptCommands: true });
    });

    it('never moves npm entries when init itself runs from npm', () => {
      const config = withServers({ tls: npmLatest });
      const [change] = planEditors([editor({ config })], auto);
      expect(change).toMatchObject({ action: 'keep', promptCommands: true });
    });
  });

  it('leaves an unreadable config alone', () => {
    const [change] = planEditors(
      [editor({ config: { state: 'unreadable' } })],
      auto
    );
    expect(change.action).toBe('keep');
    expect(describeChange(change)).toContain('fix it first');
  });
});

describe('freeGateways', () => {
  it('counts gateways with nothing behind them, not ones serving something else', () => {
    const config = {
      mcpServers: {
        'slm-gate': { command: 'node', args: ['/x/mcp-gate/index.js'] },
        other: { command: 'my-proxy', env: { DOWNSTREAM_MCP: '' } },
        busy: {
          command: 'slm-gate',
          env: { DOWNSTREAM_MCP: '{"command":"other-toolbox"}' },
        },
        github: { command: 'gh-mcp' },
      },
    };
    expect(freeGateways(config)).toEqual(['slm-gate', 'other']);
  });

  it('does not guess between several free gateways', () => {
    const config = withServers({
      a: { command: 'x', env: { DOWNSTREAM_MCP: '' } },
      b: { command: 'y', env: { DOWNSTREAM_MCP: '' } },
    });
    expect(planEditors([editor({ config })], auto)[0].action).toBe('add');
  });
});

describe('settings file', () => {
  it('fills the template placeholders and keeps the comments', () => {
    const text = withSettings(SETTINGS_TEMPLATE, {
      TECH_LEAD_STACK_URL: 'https://dash.example',
    });
    expect(text).toContain('TECH_LEAD_STACK_URL="https://dash.example"');
    expect(text).not.toContain('# TECH_LEAD_STACK_URL');
    expect(text).toContain('# TECH_LEAD_API_KEY=""');
    expect(assignedNames(text)).toEqual(new Set(['TECH_LEAD_STACK_URL']));
  });

  it('never overwrites a value that is already set', () => {
    const text = 'GEMINI_API_KEY="keep-me"\n';
    expect(withSettings(text, { GEMINI_API_KEY: 'new' })).toBe(text);
  });

  it('fills an empty assignment and appends names it has no line for', () => {
    const text = withSettings('ANTHROPIC_API_KEY=""\n', {
      ANTHROPIC_API_KEY: 'a'.repeat(24),
      DATABASE_URL: 'postgresql://h/db',
    });
    expect(text).toBe(
      `ANTHROPIC_API_KEY="${'a'.repeat(24)}"\nDATABASE_URL="postgresql://h/db"\n`
    );
  });

  it('validates answers before they are written', () => {
    const [url, token, anthropic] = SETTING_QUESTIONS;
    expect(url.name).toBe('TECH_LEAD_STACK_URL');
    expect(url.schema.safeParse('http://dash.example').success).toBe(false);
    expect(url.schema.safeParse('https://dash.example').success).toBe(true);
    expect(url.schema.safeParse('http://localhost:3000').success).toBe(true);
    expect(token.name).toBe('TECH_LEAD_API_KEY');
    expect(token.schema.safeParse('sk-not-an-agent-token').success).toBe(false);
    expect(token.schema.safeParse('tls_abc123').success).toBe(true);
    expect(
      anthropic.schema.safeParse('has "quote" in it and is long').success
    ).toBe(false);
  });
});
