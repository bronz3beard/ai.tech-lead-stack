// D-15: tls never edits a gateway's entry, and still sees the toolbox behind it.
import {
  GATEWAY,
  gatewayEntry,
  gatewayEntryFromNpm,
} from './__tests__/gateway-entry.fixture';
import { checkEditor } from './doctor-checks';
import type { EditorState } from './init-plan';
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
