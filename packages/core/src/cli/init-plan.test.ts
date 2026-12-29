import {
  type EditorState,
  type PlanOptions,
  type HookEditor,
  commandServer,
  describeChange,
  describeHooks,
  editorNames,
  planEditors,
  planHooks,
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
  behindGateway: null,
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

  it('adds its own server beside a free gateway, and never edits the gateway', () => {
    const config = withServers({
      'my-gate': {
        command: 'my-gate',
        args: ['mcp'],
        env: { DOWNSTREAM_MCP: '' },
      },
    });
    expect(planEditors([editor({ config })], auto)[0]).toMatchObject({
      action: 'add',
      name: 'tls',
    });
  });

  describe('slash commands as MCP prompts (Claude Code)', () => {
    const gatewayWith = (downstream: object | string) => ({
      command: 'my-gate',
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

    it('with --behind-gateway, writes no tools entry and adds the prompts-only entry when the gateway does not pass prompts', () => {
      const behind = (passesPrompts: boolean) => ({
        ...auto,
        behindGateway: { passesPrompts },
      });
      const changes = planEditors([editor({})], behind(false));
      expect(changes[0]).toEqual({
        action: 'behind-gateway',
        target: editor({}),
        prompts: {
          name: 'tls',
          server: { ...npx, env: { TLS_SERVE: 'prompts' } },
        },
      });
      expect(commandServer(changes)).toBeNull();
      for (const change of [
        planEditors([editor({})], behind(true))[0],
        planEditors([editor({ editor: 'cursor' })], behind(false))[0],
      ]) {
        expect(change.action).toBe('keep');
        expect(describeChange(change)).toContain('behind your gateway');
      }
    });

    it("adds a prompts-only entry beside an existing gateway, starting the gateway's toolbox", () => {
      const downstream = {
        command: 'node',
        args: ['/code/tls/dist/mcp-server.mjs'],
        env: { TECH_LEAD_STACK_URL: 'https://dash.example' },
      };
      const config = withServers({ 'my-gate': gatewayWith(downstream) });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toEqual(
        expect.objectContaining({
          action: 'prompts-entry',
          gateway: 'my-gate',
          name: 'tls',
          server: {
            ...downstream,
            env: { ...downstream.env, TLS_SERVE: 'prompts' },
          },
        })
      );
      expect(describeChange(changes[0])).toContain(
        '"my-gate" keeps serving the tools'
      );
      expect(commandServer(changes)).toBeNull();
    });

    it('keeps an existing prompts-only entry and writes no command files', () => {
      const config = withServers({
        'my-gate': gatewayWith({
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
        'my-gate': gatewayWith('{"url":"https://tech-lead-stack.example/mcp"}'),
      });
      const changes = planEditors([editor({ config })], auto);
      expect(changes[0]).toMatchObject({
        action: 'keep',
        connectedAs: 'my-gate',
      });
      expect(commandServer(changes)).toBe('my-gate');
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
      command: 'my-gate',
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

    it("leaves a gateway's npm toolbox as it is, and adds the slash commands beside it", () => {
      const downstream = { ...npmLatest, env: { A: '1' } };
      const gateway = {
        command: 'node',
        args: ['/code/my-gate/index.js'],
        env: {
          CLOUD_API_KEY: 'kept',
          DOWNSTREAM_MCP: JSON.stringify(downstream),
        },
      };
      const changes = planEditors(
        [editor({ config: withServers({ 'my-gate': gateway }) })],
        fromClone
      );
      expect(changes[0]).toEqual(
        expect.objectContaining({
          action: 'prompts-entry',
          gateway: 'my-gate',
          server: { ...downstream, env: { A: '1', TLS_SERVE: 'prompts' } },
        })
      );
      expect(commandServer(changes)).toBeNull();
    });

    it('moves an npm prompts entry too, and adds no second one', () => {
      const config = withServers({
        'my-gate': gatewayWith(npmLatest),
        tls: { ...npmLatest, env: { TLS_SERVE: 'prompts' } },
      });
      const [change] = planEditors([editor({ config })], fromClone);
      expect(change).toMatchObject({
        action: 'use-clone',
        promptCommands: true,
      });
      if (change.action !== 'use-clone') throw new Error(change.action);
      expect(change.servers.map((s) => s.name)).toEqual(['tls']);
      expect(change.servers[0].server).toEqual({
        ...clone,
        env: { TLS_SERVE: 'prompts' },
      });
      expect(change.prompts).toBeUndefined();
    });

    it('leaves a toolbox that already starts from a folder alone', () => {
      const config = withServers({
        'my-gate': gatewayWith({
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
      TECH_LEAD_STACK_URL: 'https://metrics.example',
    });
    expect(text).toBe(
      `ANTHROPIC_API_KEY="${'a'.repeat(24)}"\nTECH_LEAD_STACK_URL="https://metrics.example"\n`
    );
  });

  it('saves a value with `$` signs as it was given', () => {
    const value = "a$&b$$c$'d$1";
    for (const before of ['# GEMINI_API_KEY=""\n', 'GEMINI_API_KEY=""\n', ''])
      expect(withSettings(before, { GEMINI_API_KEY: value })).toContain(
        `GEMINI_API_KEY="${value}"\n`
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
    const usage = SETTING_QUESTIONS.find((q) => q.name === 'TLS_USAGE_LOG');
    expect(usage?.schema.safeParse('1').success).toBe(true);
    expect(usage?.schema.safeParse('yes').success).toBe(false);
  });
});

describe('hooks-only editors', () => {
  const codex: HookEditor = {
    editor: 'codex',
    label: 'Codex',
    installed: false,
    hooksOnly: true,
    adapter: true,
    present: false,
  };

  it('plans one hook adapter and no MCP edit for --ide codex', () => {
    expect(editorNames([editor({})], ['codex'])).toContain('codex');
    expect(planEditors([editor({})], { ...auto, editors: ['codex'] })).toEqual(
      []
    );
    const [hook] = planHooks([codex], ['codex']);
    expect(describeHooks(hook)).toMatch(/^Codex: hooks only; .*read guard/);
  });

  it('says so when the read guard is already in place', () => {
    const there = { ...codex, present: true };
    expect(describeHooks({ ...there, current: true })).toBe(
      'Codex: hooks only; add its MCP entry by hand (docs/editors/codex.md); read guard already in place'
    );
    expect(describeHooks(there)).toContain('update the read guard');
  });

  it('skips an editor that is not installed unless it is named', () => {
    expect(planHooks([codex], 'auto')).toEqual([]);
  });
});
