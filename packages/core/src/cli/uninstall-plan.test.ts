import { startsNpxPackage } from './doctor-checks';
import type { EditorState } from './init-plan';
import { planHookRemoval, planUninstall } from './uninstall-plan';

function editor(mcpServers: object): EditorState {
  return {
    id: 'cursor-mcp',
    editor: 'cursor',
    label: 'Cursor',
    path: '/home/me/.cursor/mcp.json',
    kind: 'mcp-entry',
    installed: true,
    config: { state: 'read', config: { mcpServers } },
  };
}

const npx = { command: 'npx', args: ['-y', 'tech-lead-stack@1'] };

describe('planUninstall', () => {
  it('removes a server init added through npx', () => {
    expect(planUninstall([editor({ 'tech-lead-stack': npx })])).toEqual([
      expect.objectContaining({
        action: 'remove-server',
        name: 'tech-lead-stack',
      }),
    ]);
  });

  it('leaves a gateway that starts the toolbox as it is', () => {
    const gateway = {
      command: 'my-gate',
      env: { DOWNSTREAM_MCP: JSON.stringify(npx) },
    };
    expect(planUninstall([editor({ 'my-gate': gateway })])).toEqual([
      expect.objectContaining({ action: 'leave-gateway', name: 'my-gate' }),
    ]);
  });

  it('leaves clone setups and unrelated servers alone', () => {
    const changes = planUninstall([
      editor({
        // install.sh's default name, with a clone folder named anything.
        'tech-lead-stack': {
          command: 'npm',
          args: ['--prefix', '/code/tls', 'run', 'mcp:start'],
        },
        tls: { command: 'node', args: ['/code/tls/dist/mcp-server.mjs'] },
        github: { command: 'gh-mcp' },
      }),
    ]);
    expect(
      changes.map((c) => [c.action, (c as { name: string }).name])
    ).toEqual([
      ['leave-clone', 'tech-lead-stack'],
      ['leave-clone', 'tls'],
    ]);
  });

  it('skips editors whose config is missing or unreadable', () => {
    const missing = { ...editor({}), config: { state: 'missing' as const } };
    const unreadable = {
      ...editor({}),
      config: { state: 'unreadable' as const },
    };
    expect(planUninstall([missing, unreadable])).toEqual([]);
  });
});

describe('helpers', () => {
  it('recognises only the published package started by npx', () => {
    expect(startsNpxPackage(npx)).toBe(true);
    expect(
      startsNpxPackage({ command: 'npx', args: ['-y', 'tech-lead-stack'] })
    ).toBe(true);
    expect(
      startsNpxPackage({ command: 'npx', args: ['-y', 'tech-lead-stack-fork'] })
    ).toBe(false);
    expect(
      startsNpxPackage({ command: 'node', args: ['tech-lead-stack'] })
    ).toBe(false);
  });
});

describe('planHookRemoval', () => {
  const codex = {
    editor: 'codex',
    label: 'Codex',
    installed: true,
    hooksOnly: true,
    adapter: true,
  };

  it('plans the removal of a read guard that is installed, and only that', () => {
    expect(planHookRemoval([{ ...codex, present: true }])).toHaveLength(1);
    expect(planHookRemoval([{ ...codex, present: false }])).toEqual([]);
  });
});
