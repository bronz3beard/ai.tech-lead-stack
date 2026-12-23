// D-15: tls never edits a gateway's entry, and still sees the toolbox behind it.
import {
  GATEWAY,
  emptyGatewayEntry,
  gatewayEntry,
  gatewayEntryFromNpm,
} from './__tests__/gateway-entry.fixture';
import { checkEditor } from './doctor-checks';
import {
  type EditorChange,
  type EditorState,
  planEditors,
  toolboxServer,
} from './init-plan';
import { describeUninstall, planUninstall } from './uninstall-plan';

const claude = { id: 'c', label: 'Claude Code', path: '/x/.claude.json' };
const editor = (entry: object): EditorState => ({
  ...claude,
  editor: 'claude-code',
  kind: 'mcp-entry',
  installed: true,
  config: { state: 'read', config: { mcpServers: { [GATEWAY]: entry } } },
});
const byHand = `detach the toolbox, delete DOWNSTREAM_MCP from "${GATEWAY}" by hand`;

it('uninstall leaves a gateway entry as it is and says what to delete by hand', () => {
  for (const entry of [gatewayEntry, gatewayEntryFromNpm]) {
    const [change] = planUninstall([editor(entry)]);
    expect(change.action).toBe('leave-gateway');
    expect(describeUninstall(change)).toContain(byHand);
  }
});

it('doctor still sees the toolbox behind the gateway', () => {
  const config = { mcpServers: { [GATEWAY]: gatewayEntryFromNpm } };
  const check = checkEditor(claude, { state: 'read', config });
  expect(check?.status).toBe('ok');
  expect(check?.title).toContain(`through gateway "${GATEWAY}". To ${byHand}`);
});

/** The server entries a planned change writes. */
function written(change: EditorChange): string[] {
  const prompts =
    'prompts' in change && change.prompts ? [change.prompts.name] : [];
  if (change.action === 'keep') return [];
  if (change.action === 'rename') return [change.from, change.to];
  if (change.action === 'use-clone')
    return [...change.servers.map((s) => s.name), ...prompts];
  if (change.action === 'behind-gateway') return prompts;
  return [change.name];
}

it.each([
  ['from a clone, init from npm', gatewayEntry, null],
  [
    'from a clone, init from a clone',
    gatewayEntry,
    '/code/tls/dist/mcp-server.mjs',
  ],
  [
    'from npm, init from a clone',
    gatewayEntryFromNpm,
    '/code/tls/dist/mcp-server.mjs',
  ],
  ['with nothing behind it', emptyGatewayEntry, null],
  [
    'with an empty DOWNSTREAM_MCP',
    { ...emptyGatewayEntry, env: { DOWNSTREAM_MCP: '' } },
    null,
  ],
])('init leaves a gateway entry %s as it is', (_, entry, cloneEntry) => {
  const server = toolboxServer({ version: '2.7.0', cloneEntry });
  const options = {
    editors: 'auto' as const,
    behindGateway: null,
    server,
    fromClone: !!cloneEntry,
  };
  const [change] = planEditors([editor(entry)], options);
  if (written(change).includes(GATEWAY))
    throw new Error(
      `init rewrote DOWNSTREAM_MCP in the gateway entry (${change.action})`
    );
});
