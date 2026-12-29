/**
 * What `tech-lead-stack init` will change in each editor, decided from plain
 * values so it can be tested without touching a real config. init.ts reads the
 * editors, shows this plan, asks once, then applies it.
 *
 * Rules, in order:
 *   1. An editor whose config can't be read is left alone.
 *   2. An editor that already reaches the toolbox (directly or through a
 *      gateway) is left alone; a clone setup is never replaced with npx.
 *      Run from a clone, init moves its own entries that start the toolbox
 *      from npm onto that clone (their env is kept); a gateway's is left.
 *   3. With --behind-gateway, init writes no tools entry: the user puts the
 *      entry `mcp-entry` prints behind their gateway. tls never edits a
 *      gateway and knows none by name.
 *   4. Otherwise the toolbox is added as its own server.
 * A later run keeps --behind-gateway without the flag (init-choices.ts).
 *
 * In editors that show MCP prompts as slash commands (PROMPT_COMMAND_EDITORS),
 * the skills come as prompts from an entry named "tls": a prompt proves the
 * user picked it. An entry still named "tech-lead-stack" is renamed, and one
 * behind a gateway gets a prompts-only "tls" entry beside it (TLS_SERVE=prompts),
 * so the gateway keeps serving the tools unchanged. With --behind-gateway that
 * entry is added only when the gateway does not pass MCP prompts.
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
      /** A prompts-only entry for the slash commands, beside the gateway. */
      prompts: { name: string; server: ServerEntry };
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
  /** --behind-gateway, with the answer to "Does your gateway pass MCP prompts?" */
  behindGateway: { passesPrompts: boolean } | null;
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
    // Only init's own entries; a gateway's DOWNSTREAM_MCP is never rewritten.
    const fromNpm = options.fromClone
      ? existing.filter((e) => e.from === 'npm' && e.via === 'direct')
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
          server: { ...servers[e.name], ...options.server },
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

  if (options.behindGateway) {
    return promptEditor && nameFree && !options.behindGateway.passesPrompts
      ? {
          action: 'behind-gateway',
          target,
          prompts: {
            name: SERVER_NAME,
            server: promptsOnly({ ...options.server }),
          },
        }
      : {
          action: 'keep',
          target,
          reason: 'you put the toolbox behind your gateway',
        };
  }
  if (!nameFree) {
    if (existing.some((e) => e.name === SERVER_NAME))
      return {
        action: 'keep',
        target,
        reason: `"${SERVER_NAME}" serves only the slash commands; delete that entry, then run init again to add the tools`,
      };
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
      return `${label}: add a "${change.prompts.name}" entry that serves only the slash commands; you put the toolbox behind your gateway`;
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

/** Editor names --ide accepts; the hooks-only ones come from the hook registry. */
export const editorNames = (
  states: EditorState[],
  hooksOnly: string[] = []
) => [...new Set([...states.map((s) => s.editor), ...hooksOnly])];

/** One editor as the hook registry (install/editors/index.mjs) knows it. */
export interface HookEditor {
  editor: string;
  label: string;
  installed: boolean;
  /** init adds no MCP entry for it: that is done by hand. */
  hooksOnly: boolean;
  /** A read-guard adapter exists for it, and its entries are in place. */
  adapter: boolean;
  present: boolean;
  /** Those entries run the node and the script this run would write. */
  current?: boolean;
}

/** The selected editors init has something to say or do about hooks for. */
export const planHooks = (facts: HookEditor[], editors: string[] | 'auto') =>
  facts.filter(
    (f) =>
      (f.adapter || f.hooksOnly) &&
      (editors === 'auto' ? f.installed : editors.includes(f.editor))
  );

export const describeHooks = (e: HookEditor) =>
  `${e.label}: ` +
  [
    e.hooksOnly &&
      `hooks only; add its MCP entry by hand (docs/editors/${e.editor}.md)`,
    e.adapter &&
      (e.current
        ? 'read guard already in place'
        : e.present
          ? 'update the read guard (the path of node or of its script changed)'
          : 'add the read guard, so skills are loaded with get_skills and never read from a file'),
  ]
    .filter(Boolean)
    .join('; ');

/** The editor gets its slash commands as prompts from a "tls" entry. */
export function servesPromptCommands(change: EditorChange): boolean {
  switch (change.action) {
    case 'add':
      return PROMPT_COMMAND_EDITORS.has(change.target.editor);
    case 'rename':
    case 'prompts-entry':
    case 'behind-gateway':
      return true;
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
