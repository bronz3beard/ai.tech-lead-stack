/**
 * What `tech-lead-stack init` will change in each editor, decided from plain
 * values so it can be tested without touching a real config. init.ts reads the
 * editors, shows this plan, asks once, then applies it.
 *
 * Rules, in order:
 *   1. An editor whose config can't be read is left alone.
 *   2. An editor that already reaches the toolbox (directly or through a
 *      gateway) is left alone; a clone setup is never replaced with npx.
 *      Run from a clone, init moves entries that start the toolbox from npm
 *      onto that clone (their env is kept), so one copy serves everything.
 *   3. If the editor has a gateway with nothing behind it yet (slm-gate, or
 *      any server with an empty DOWNSTREAM_MCP), the toolbox goes behind it,
 *      so the tools are not listed twice.
 *   4. Otherwise the toolbox is added as its own server.
 *
 * In editors that show MCP prompts as slash commands (PROMPT_COMMAND_EDITORS),
 * the skills come as prompts from an entry named "tls": a prompt proves the
 * user picked it. An entry still named "tech-lead-stack" is renamed, and one
 * behind a gateway gets a prompts-only "tls" entry beside it (TLS_SERVE=prompts),
 * so the gateway keeps serving the tools unchanged.
 */
import path from 'node:path';

import {
  type EditorConfig,
  findToolboxEntries,
  versionAtLeast,
} from './doctor-checks.js';

export const SERVER_NAME = 'tls';
/** The key installs used before the rename; init renames it where it matters. */
export const LEGACY_SERVER_NAME = 'tech-lead-stack';
/** Editors that list a server's prompts as /<key>:<prompt> slash commands. */
const PROMPT_COMMAND_EDITORS = new Set(['claude-code']);

/** A server spec with its env block, as an editor config holds it. */
type ServerEntry = Record<string, unknown>;

export interface ServerSpec {
  command: string;
  args: string[];
}

export interface EditorState {
  id: string;
  editor: string;
  label: string;
  path: string;
  kind: string;
  installed: boolean;
  config: EditorConfig;
}

export type EditorChange =
  | { action: 'add'; target: EditorState; name: string; server: ServerSpec }
  | {
      action: 'behind-gateway';
      target: EditorState;
      gateway: string;
      env: Record<string, string>;
      /** A prompts-only entry for the slash commands, beside the gateway. */
      prompts?: { name: string; server: ServerEntry };
    }
  | { action: 'rename'; target: EditorState; from: string; to: string }
  | {
      action: 'use-clone';
      target: EditorState;
      /** The clone's server file, for the plan. */
      clone: string;
      /** The entries that started the toolbox from npm, now started from the clone. */
      servers: { name: string; server: ServerEntry }[];
      /** A prompts-only entry for the slash commands, beside the gateway. */
      prompts?: { name: string; server: ServerEntry };
      connectedAs: string;
      promptCommands: boolean;
    }
  | {
      action: 'prompts-entry';
      target: EditorState;
      gateway: string;
      name: string;
      server: ServerEntry;
    }
  | {
      action: 'keep';
      target: EditorState;
      reason: string;
      /** The server name the editor already reaches the toolbox by. */
      connectedAs?: string;
      /** The slash commands already come as prompts from a "tls" entry. */
      promptCommands?: boolean;
    };

export interface PlanOptions {
  /** Editor names from --ide, or 'auto' for every installed editor. */
  editors: string[] | 'auto';
  /** A gateway server name from --gateway, 'auto', or 'none'. */
  gateway: string;
  server: ServerSpec;
  /** init runs from a clone, and `server` starts that clone. */
  fromClone: boolean;
}

/**
 * The npm package an editor's server and `./.ai/rtk-run` call: the major
 * version of the package that runs init, so both pick up the same release.
 */
export const npmPackage = (version: string): string =>
  `tech-lead-stack@${version.split('.')[0]}`;

/** What an editor should start: the clone init runs from, else the npm package. */
export function toolboxServer({
  version,
  cloneEntry,
}: {
  version: string;
  cloneEntry: string | null;
}): ServerSpec {
  if (cloneEntry) return { command: 'node', args: [cloneEntry] };
  return {
    command: 'npx',
    args: ['-y', npmPackage(version)],
  };
}

type Server = {
  command?: unknown;
  args?: unknown;
  env?: Record<string, unknown>;
};

const looksLikeSlmGate = (server: Server) =>
  /slm-gate|mcp-gate/.test(JSON.stringify([server.command, server.args]));

/** Gateways in a config with nothing behind them yet. */
export function freeGateways(config: unknown): string[] {
  const servers = (config as { mcpServers?: Record<string, Server> } | null)
    ?.mcpServers;
  if (!servers || typeof servers !== 'object') return [];
  return Object.entries(servers)
    .filter(([, server]) => {
      const downstream = server?.env?.DOWNSTREAM_MCP;
      return (
        downstream === '' ||
        (downstream === undefined && looksLikeSlmGate(server))
      );
    })
    .map(([name]) => name);
}

function gatewayEnv(config: unknown, gateway: string, server: ServerSpec) {
  const entry = (config as { mcpServers: Record<string, Server> }).mcpServers[
    gateway
  ];
  return {
    DOWNSTREAM_MCP: JSON.stringify(server),
    // slm-gate's switch for this toolbox's payloads.
    ...(looksLikeSlmGate(entry) ? { TLS_ADAPTER: 'on' } : {}),
  };
}

/** With 'auto', only an unambiguous single gateway is used. */
function pickGateway(free: string[], wanted: string): string | undefined {
  if (wanted === 'auto') return free.length === 1 ? free[0] : undefined;
  return free.includes(wanted) ? wanted : undefined;
}

const promptsOnly = (spec: ServerEntry): ServerEntry => ({
  ...spec,
  env: { ...(spec.env as object | undefined), TLS_SERVE: 'prompts' },
});

/** The toolbox a gateway starts, as a prompts-only entry; null for a URL. */
function promptsBeside(gateway: Server | undefined): ServerEntry | null {
  const downstream = gateway?.env?.DOWNSTREAM_MCP;
  if (typeof downstream !== 'string') return null;
  try {
    const spec = JSON.parse(downstream) as ServerEntry;
    return typeof spec.command === 'string' ? promptsOnly(spec) : null;
  } catch {
    return null;
  }
}

/** An entry that starts the toolbox from npm, started from the clone; env kept. */
function onClone(
  entry: Server,
  via: 'direct' | 'gateway',
  clone: ServerSpec
): ServerEntry {
  if (via === 'direct') return { ...entry, ...clone };
  // findToolboxEntries marks a gateway 'npm' only when DOWNSTREAM_MCP parses.
  const downstream = JSON.parse(String(entry.env?.DOWNSTREAM_MCP)) as object;
  return {
    ...entry,
    env: {
      ...entry.env,
      DOWNSTREAM_MCP: JSON.stringify({ ...downstream, ...clone }),
    },
  };
}

function planOne(target: EditorState, options: PlanOptions): EditorChange {
  if (target.config.state === 'unreadable') {
    return {
      action: 'keep',
      target,
      reason: `can't read ${target.path}; fix it first`,
    };
  }
  const config = target.config.state === 'read' ? target.config.config : {};
  const servers =
    (config as { mcpServers?: Record<string, Server> } | null)?.mcpServers ??
    {};
  const nameFree = !(SERVER_NAME in servers);
  const promptEditor = PROMPT_COMMAND_EDITORS.has(target.editor);
  const existing = findToolboxEntries(config);
  const tools = existing.filter((e) => e.serves === 'all');
  if (tools.length > 0) {
    const first = tools[0];
    const keep: EditorChange = {
      action: 'keep',
      target,
      reason: `already connected ${first.via === 'gateway' ? `through "${first.name}"` : `as "${first.name}"`}`,
      connectedAs: first.name,
    };
    const fromNpm = options.fromClone
      ? existing.filter((e) => e.from === 'npm')
      : [];
    if (fromNpm.length > 0) {
      const served =
        existing.some((e) => e.serves === 'prompts') ||
        (first.via === 'direct' && first.name === SERVER_NAME);
      const addPrompts =
        promptEditor && first.via === 'gateway' && !served && nameFree;
      return {
        action: 'use-clone',
        target,
        clone: options.server.args.join(' '),
        servers: fromNpm.map((e) => ({
          name: e.name,
          server: onClone(servers[e.name], e.via, options.server),
        })),
        ...(addPrompts
          ? {
              prompts: {
                name: SERVER_NAME,
                server: promptsOnly({ ...options.server }),
              },
            }
          : {}),
        connectedAs: first.name,
        promptCommands: promptEditor && (served || addPrompts),
      };
    }
    if (!promptEditor) return keep;
    if (first.via === 'direct') {
      if (first.name === SERVER_NAME) return { ...keep, promptCommands: true };
      return first.name === LEGACY_SERVER_NAME && nameFree
        ? { action: 'rename', target, from: first.name, to: SERVER_NAME }
        : keep;
    }
    if (existing.some((e) => e.serves === 'prompts')) {
      return { ...keep, promptCommands: true };
    }
    const server = nameFree ? promptsBeside(servers[first.name]) : null;
    return server
      ? {
          action: 'prompts-entry',
          target,
          gateway: first.name,
          name: SERVER_NAME,
          server,
        }
      : keep;
  }

  if (options.gateway !== 'none') {
    const chosen = pickGateway(freeGateways(config), options.gateway);
    if (chosen) {
      return {
        action: 'behind-gateway',
        target,
        gateway: chosen,
        env: gatewayEnv(config, chosen, options.server),
        ...(promptEditor && nameFree
          ? {
              prompts: {
                name: SERVER_NAME,
                server: promptsOnly({ ...options.server }),
              },
            }
          : {}),
      };
    }
  }
  if (!nameFree) {
    return {
      action: 'keep',
      target,
      reason: `another server is already named "${SERVER_NAME}"; rename it, then run init again`,
    };
  }
  return { action: 'add', target, name: SERVER_NAME, server: options.server };
}

export function planEditors(
  states: EditorState[],
  options: PlanOptions
): EditorChange[] {
  const selected = states.filter((s) =>
    options.editors === 'auto'
      ? s.installed
      : options.editors.includes(s.editor)
  );
  return selected.map((s) => planOne(s, options));
}

export function describeChange(change: EditorChange): string {
  const label = change.target.label;
  switch (change.action) {
    case 'add':
      return `${label}: add the toolbox (${change.target.path})`;
    case 'behind-gateway':
      return (
        `${label}: put the toolbox behind your "${change.gateway}" gateway, so its tools are not listed twice` +
        (change.prompts
          ? `, and add a "${change.prompts.name}" entry that serves only the slash commands`
          : '')
      );
    case 'rename':
      return `${label}: rename the toolbox entry "${change.from}" to "${change.to}", so its slash commands are /${change.to}:<skill> and are recorded as yours`;
    case 'prompts-entry':
      return `${label}: add a "${change.name}" entry beside "${change.gateway}" that serves only the slash commands (/${change.name}:<skill>), recorded as yours; "${change.gateway}" keeps serving the tools`;
    case 'use-clone':
      return (
        `${label}: start the toolbox from this clone (${change.clone}) instead of npm, in "${change.servers.map((s) => s.name).join('", "')}"` +
        (change.prompts
          ? `, and add a "${change.prompts.name}" entry that serves only the slash commands`
          : '')
      );
    case 'keep':
      return `${label}: no change, ${change.reason}`;
  }
}

/** Editor names --ide accepts, for the error message on a typo. */
export const editorNames = (states: EditorState[]) => [
  ...new Set(states.map((s) => s.editor)),
];

/** The editor gets its slash commands as prompts from a "tls" entry. */
export function servesPromptCommands(change: EditorChange): boolean {
  switch (change.action) {
    case 'add':
      return PROMPT_COMMAND_EDITORS.has(change.target.editor);
    case 'rename':
    case 'prompts-entry':
      return true;
    case 'behind-gateway':
      return Boolean(change.prompts);
    case 'use-clone':
      return change.promptCommands;
    case 'keep':
      return Boolean(change.promptCommands);
  }
}

/**
 * The server name Claude Code's /tls:* command files must call tools by: the
 * gateway's name when one fronts the toolbox. Null when Claude Code is not
 * being set up, its config can't be read, or its slash commands come as
 * prompts (then no command files are written, and old ones are removed).
 */
export function commandServer(changes: EditorChange[]): string | null {
  const change = changes.find((c) => c.target.editor === 'claude-code');
  if (!change || servesPromptCommands(change)) return null;
  if (change.action === 'add') return change.name;
  if (change.action === 'behind-gateway') return change.gateway;
  return change.action === 'keep' || change.action === 'use-clone'
    ? (change.connectedAs ?? null)
    : null;
}

export type RtkPlan =
  | { action: 'none' }
  | { action: 'install'; dir: string; reason: 'missing' | 'outdated' }
  | { action: 'managed'; binary: string };

/**
 * Installs RTK when it is missing or older than the tested release, into the
 * folder of the copy people already run (so the new one is the one found).
 * A copy a package manager owns is left to that package manager.
 */
export function planRtk({
  binary,
  version,
  pinned,
  managed,
  defaultDir,
}: {
  binary: string | null;
  version: string | null;
  pinned: string;
  managed: boolean;
  defaultDir: string;
}): RtkPlan {
  if (binary && version && versionAtLeast(version, pinned))
    return { action: 'none' };
  if (binary && managed) return { action: 'managed', binary };
  if (!binary) return { action: 'install', dir: defaultDir, reason: 'missing' };
  return { action: 'install', dir: path.dirname(binary), reason: 'outdated' };
}

export function describeRtk(plan: RtkPlan, pinned: string): string | null {
  const release = pinned.replace(/^v/, '');
  switch (plan.action) {
    case 'none':
      return null;
    case 'managed':
      return `RTK: yours is older than ${release} and managed by Homebrew; update it with: brew upgrade rtk`;
    case 'install':
      return plan.reason === 'missing'
        ? `RTK: install ${release} into ${plan.dir} (it cuts the tokens your assistant spends reading command output)`
        : `RTK: update to ${release} in ${plan.dir}`;
  }
}
