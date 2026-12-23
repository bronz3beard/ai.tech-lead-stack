/**
 * What `tech-lead-stack uninstall` removes from each editor: only what the npx
 * `init` added. A server started with `npx ... tech-lead-stack` is removed; a
 * gateway is the user's own server and is left as it is, with the one setting
 * to delete by hand; a clone setup is left for cleanup.sh. Pure, so it can be
 * tested.
 */
import {
  detachByHand,
  findToolboxEntries,
  startsNpxPackage,
} from './doctor-checks.js';
import type { EditorState, HookEditor } from './init-plan.js';

export type UninstallChange =
  | { action: 'remove-server'; target: EditorState; name: string }
  | { action: 'leave-gateway'; target: EditorState; name: string }
  | { action: 'leave-clone'; target: EditorState; name: string };

type Server = {
  command?: unknown;
  args?: unknown;
  env?: Record<string, unknown>;
};

/** Same rule doctor uses, so the two always agree on what is the toolbox. */
const toolboxEntry = (name: string, server: Server) =>
  findToolboxEntries({ mcpServers: { [name]: server } })[0];

export function planUninstall(states: EditorState[]): UninstallChange[] {
  const changes: UninstallChange[] = [];
  for (const target of states) {
    if (target.config.state !== 'read') continue;
    const servers = (
      target.config.config as { mcpServers?: Record<string, Server> }
    ).mcpServers;
    if (!servers || typeof servers !== 'object') continue;

    for (const [name, server] of Object.entries(servers)) {
      const entry = toolboxEntry(name, server);
      if (startsNpxPackage(server)) {
        changes.push({ action: 'remove-server', target, name });
      } else if (entry?.via === 'gateway') {
        changes.push({ action: 'leave-gateway', target, name });
      } else if (entry) {
        changes.push({ action: 'leave-clone', target, name });
      }
    }
  }
  return changes;
}

export function describeUninstall(change: UninstallChange): string {
  const label = change.target.label;
  switch (change.action) {
    case 'remove-server':
      return `${label}: remove the "${change.name}" server`;
    case 'leave-gateway':
      return `${label}: "${change.name}" is a gateway that starts the toolbox; left as is. ${detachByHand(change.name)}`;
    case 'leave-clone':
      return `${label}: "${change.name}" was set up from a clone; left as is (use scripts/cleanup.sh in the clone)`;
  }
}

/** The editors whose read-guard entries uninstall takes out again. */
export const planHookRemoval = (facts: HookEditor[]): HookEditor[] =>
  facts.filter((f) => f.adapter && f.present);

export const describeHookRemoval = (e: HookEditor) =>
  `${e.label}: remove the read guard`;
