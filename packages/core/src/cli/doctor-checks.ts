/**
 * The decisions behind `tech-lead-stack doctor`, kept free of file, network
 * and process access so they can be tested with plain values. doctor.ts
 * gathers the facts and passes them in.
 */
import type { UpgradeNote } from '../lib/install-record.js';

export type CheckStatus = 'ok' | 'info' | 'warn' | 'fail';

export interface Check {
  id: string;
  status: CheckStatus;
  title: string;
  fix?: string;
}

/** Settings whose presence doctor reports. Values are never read out. */
export const KNOWN_SETTINGS = [
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'OPENAI_API_KEY',
  'LOCAL_MODEL_ENDPOINT',
  'LOCAL_MODEL_NAME',
  'TECH_LEAD_STACK_URL',
  'TECH_LEAD_API_KEY',
] as const;

// knowledge-items, which the server loads, needs Node 26.
const MIN_NODE = [26, 0] as const;
// @latest, not a pinned major: init then registers the right `@<major>` itself,
// and a pinned one here (it was @1) runs an outdated init after each major.
const INIT = 'npx -y tech-lead-stack@latest init';

type Env = Record<string, string | undefined>;
const isSet = (env: Env, name: string) => Boolean(env[name]?.trim());

export function checkNode(version: string): Check {
  const [major, minor] = version.replace(/^v/, '').split('.').map(Number);
  const ok =
    major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  return ok
    ? { id: 'node', status: 'ok', title: `Node.js ${version}` }
    : {
        id: 'node',
        status: 'fail',
        title: `Node.js ${version} is too old; version 26 or later is needed`,
        fix: 'Install the current LTS from https://nodejs.org, then run this again.',
      };
}

export function checkPlatform(platform: string): Check | null {
  if (platform !== 'win32') return null;
  return {
    id: 'platform',
    status: 'warn',
    title: 'Windows: the setup commands support macOS, Linux and WSL',
    fix: 'Run this inside WSL: https://learn.microsoft.com/windows/wsl/install',
  };
}

/** Which features the settings in view turn on. */
export function checkFeatures(env: Env): Check[] {
  const gemini =
    isSet(env, 'GEMINI_API_KEY') || isSet(env, 'GOOGLE_GENERATIVE_AI_API_KEY');
  const byo = isSet(env, 'ANTHROPIC_API_KEY') && gemini;
  const local =
    isSet(env, 'LOCAL_MODEL_ENDPOINT') && isSet(env, 'LOCAL_MODEL_NAME');
  return [
    {
      id: 'tier-subscription',
      status: 'ok',
      title:
        'Subscription tiers (sub-pro, sub-max): use the Claude, Gemini or ChatGPT plan your editor is signed in with; nothing to set here',
    },
    byo
      ? {
          id: 'tier-byo',
          status: 'ok',
          title: 'Two-model reflexion loop (byo): ready',
        }
      : {
          id: 'tier-byo',
          status: 'info',
          title: 'Two-model reflexion loop (byo): off, optional',
          fix: 'Add ANTHROPIC_API_KEY and GEMINI_API_KEY to ~/.tech-lead-stack/.env to turn it on.',
        },
    local
      ? { id: 'tier-local', status: 'ok', title: 'Offline tier (local): ready' }
      : {
          id: 'tier-local',
          status: 'info',
          title: 'Offline tier (local): off, optional',
          fix: 'Set LOCAL_MODEL_ENDPOINT and LOCAL_MODEL_NAME to use a model on your computer (for example Ollama).',
        },
  ];
}

export interface ToolboxEntry {
  /** The server name the editor lists. */
  name: string;
  via: 'direct' | 'gateway';
  /** Known setting names in the entry's env block (values are not kept). */
  settings: string[];
  /** Started from the npm package, or from a downloaded folder (a clone). */
  from: 'npm' | 'folder';
  /** "prompts": a slash-commands-only entry beside a gateway (TLS_SERVE=prompts). */
  serves: 'all' | 'prompts';
}

/** A server spec that starts the published package through npx. */
export function startsNpxPackage(spec: unknown): boolean {
  const { command, args } = (spec ?? {}) as {
    command?: unknown;
    args?: unknown;
  };
  return (
    command === 'npx' &&
    Array.isArray(args) &&
    args.some((a) => typeof a === 'string' && /^tech-lead-stack(@|$)/.test(a))
  );
}

const parsedOrNull = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

const reachesToolbox = (text: string) =>
  /tech-lead-stack|mcp-server\.mjs/.test(text);

const knownIn = (env: unknown): string[] =>
  env && typeof env === 'object'
    ? KNOWN_SETTINGS.filter((k) => isSet(env as Env, k))
    : [];

function downstreamSettings(downstream: string): string[] {
  try {
    return knownIn((JSON.parse(downstream) as { env?: unknown }).env);
  } catch {
    return [];
  }
}

/** Finds the servers in an editor's MCP config that reach this toolbox. */
export function findToolboxEntries(config: unknown): ToolboxEntry[] {
  const servers = (config as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== 'object') return [];

  const entries: ToolboxEntry[] = [];
  for (const [name, raw] of Object.entries(servers)) {
    const server = (raw ?? {}) as {
      command?: unknown;
      args?: unknown;
      env?: Env;
    };
    const downstream = server.env?.DOWNSTREAM_MCP;
    if (typeof downstream === 'string' && reachesToolbox(downstream)) {
      entries.push({
        name,
        via: 'gateway',
        settings: [...knownIn(server.env), ...downstreamSettings(downstream)],
        from: startsNpxPackage(parsedOrNull(downstream)) ? 'npm' : 'folder',
        serves: 'all',
      });
    } else if (
      name === 'tech-lead-stack' ||
      reachesToolbox(JSON.stringify([server.command, server.args]))
    ) {
      entries.push({
        name,
        via: 'direct',
        settings: knownIn(server.env),
        from: startsNpxPackage(server) ? 'npm' : 'folder',
        serves: server.env?.TLS_SERVE === 'prompts' ? 'prompts' : 'all',
      });
    }
  }
  return entries;
}

/** What to do by hand to stop a gateway starting the toolbox: tls never edits it. */
export const detachByHand = (gateway: string) =>
  `To detach the toolbox, delete DOWNSTREAM_MCP from "${gateway}" by hand.`;

export type EditorConfig =
  | { state: 'missing' }
  | { state: 'unreadable' }
  | { state: 'read'; config: unknown };

/** The init that also sets up an editor an earlier --ide left out. */
const initWith = (editor: string) => `${INIT} --ide ${editor}`;

export function checkEditor(
  {
    id,
    label,
    path,
    installed = false,
    behindGateway = false,
    leftOut,
  }: {
    id: string;
    label: string;
    path: string;
    /** On this computer, also when it has no config file yet. */
    installed?: boolean;
    /** The user put the toolbox behind a gateway (init-choices.ts). */
    behindGateway?: boolean;
    /** Its --ide name, when an earlier --ide left it out. */
    leftOut?: string;
  },
  file: EditorConfig
): Check | null {
  if (file.state === 'missing' && !installed) return null;
  if (file.state === 'unreadable') {
    return {
      id,
      status: 'warn',
      title: `${label}: can't read ${path}`,
      fix: 'The file has a formatting error. Fix or restore it (a .bak copy may sit next to it).',
    };
  }

  const found = file.state === 'read' ? findToolboxEntries(file.config) : [];
  // A prompts-only entry serves the slash commands beside a gateway that serves
  // the tools; it lists no tool, so it is not a second connection.
  const entries = found.filter((e) => e.serves === 'all');
  const prompts = found.find((e) => e.serves === 'prompts');
  if (entries.length === 0 && prompts) {
    return {
      id,
      status: 'warn',
      title: `${label}: only the slash commands entry "${prompts.name}" is set up; the toolbox's tools are not`,
      // `init --behind-gateway` wrote it; plain init would add a second tools entry.
      fix: 'Your gateway serves the tools: add the entry that `npx -y tech-lead-stack@latest mcp-entry` prints to it (see docs/mcp-proxy-setup.md), then restart this editor.',
    };
  }
  if (entries.length === 0 && behindGateway) {
    return {
      id,
      status: 'info',
      title: `${label}: no toolbox entry of its own, because you put the toolbox behind your gateway (doctor cannot see inside it)`,
    };
  }
  if (entries.length === 0) {
    return {
      id,
      status: 'info',
      title: `${label}: installed, toolbox not added`,
      fix: `Run: ${leftOut ? initWith(leftOut) : INIT}`,
    };
  }
  const describe = (e: ToolboxEntry) =>
    (e.via === 'gateway'
      ? `through gateway "${e.name}"`
      : `directly as "${e.name}"`) +
    (e.from === 'folder' ? ' from a downloaded folder' : '');
  const settings = [...new Set(entries.flatMap((e) => e.settings))];
  const suffix = settings.length ? ` (sets ${settings.join(', ')})` : '';

  if (entries.length > 1) {
    return {
      id,
      status: 'warn',
      title: `${label}: toolbox connected more than once: ${entries.map(describe).join(', ')}`,
      fix: `Keep one. Every tool appears once per entry, so the assistant sees duplicates. Remove the extra entry from ${path}.`,
    };
  }
  return {
    id,
    status: 'ok',
    title:
      `${label}: connected ${describe(entries[0])}${suffix}` +
      (prompts ? `; slash commands from "${prompts.name}"` : '') +
      (entries[0].via === 'gateway'
        ? `. ${detachByHand(entries[0].name)}`
        : ''),
  };
}

/** `editorChecks`: every editor init would set up, hooks-only ones too. */
export function checkAnyEditor(editorChecks: (Check | null)[]): Check | null {
  if (editorChecks.some(Boolean)) return null;
  return {
    id: 'editors',
    status: 'warn',
    title: 'No supported editor found on this computer',
    fix: `Install Claude Code, Claude Desktop, Cursor, Continue, Gemini or Cline, then run: ${INIT}`,
  };
}

/** What doctor.ts found about the installed editor files and their refresh. */
/**
 * A project whose whole .ai folder is a link to a toolbox clone's .ai (an
 * older install.sh made it): every skill file can be read from the project,
 * around get_skills. `target` is that folder, or null.
 */
export function checkProjectLink(target: string | null): Check | null {
  if (!target) return null;
  return {
    id: 'project-link',
    status: 'warn',
    title: `This project's .ai folder is a link to the toolbox (${target}), so skill files can be read from here without get_skills`,
    fix: "From this project, run that clone's installer again: <clone>/install.sh --link . (it replaces the link with a folder that holds only what the project needs)",
  };
}

/** The move to the Developer pack, until the server has shown its note. */
export function checkUpgradeNote(note: UpgradeNote | null): Check | null {
  if (!note) return null;
  const removed = note.removed.length;
  return {
    id: 'upgrade-note',
    status: 'info',
    title:
      'This install is now the Developer pack' +
      (removed > 0
        ? `: ${removed} file${removed === 1 ? '' : 's'} removed`
        : '') +
      (note.kept.length > 0
        ? `, ${note.kept.length} kept because you changed them (${note.kept.join(', ')})`
        : ''),
    fix: `Design, product-manager and recruiting skills are optional packs: ${INIT} --design, --pm or --hr. Run ${INIT} once to add the read guard.`,
  };
}

export interface EditorFilesState {
  /** Version that last wrote them (the install record). */
  installed: string | null;
  running: string;
  /** The record lists surfaces (written by an install that records them). */
  recorded: boolean;
  /** The record names its packs; one from before packs existed does not. */
  packsRecorded: boolean;
  /** For an older record without surfaces: can the refresh take it over? */
  adoption: { ok: true } | { ok: false; reason: string } | null;
  /** TLS_AUTO_REFRESH is not "0". */
  autoRefresh: boolean;
  lastRefresh: { at: string; error: string | null; kept: string[] } | null;
  /** A live process holding the refresh lock for a long time, or null. */
  stuckLock: { pid: number | null; at: string | null } | null;
}

/**
 * Commands, skills and prompts copied onto this computer, and whether the
 * MCP server keeps them current at each session start.
 */
export function checkCopies(s: EditorFilesState): Check | null {
  if (!s.installed && !s.recorded) return null;
  const id = 'copies';
  const current = s.installed === s.running;
  if (!s.autoRefresh && !s.packsRecorded) {
    return {
      id,
      status: 'warn',
      title:
        'Editor files: the move to the Developer pack is pending, because automatic refresh is off (TLS_AUTO_REFRESH=0)',
      fix: `Apply it with: ${INIT} (add --design, --pm or --hr for the packs you use)`,
    };
  }
  if (!s.autoRefresh) {
    return {
      id,
      status: current ? 'info' : 'warn',
      title: current
        ? 'Editor files: current; automatic refresh is off (TLS_AUTO_REFRESH=0)'
        : `Editor files were installed by v${s.installed}; v${s.running} is running, and automatic refresh is off (TLS_AUTO_REFRESH=0)`,
      ...(current ? {} : { fix: `Refresh them with: ${INIT}` }),
    };
  }
  if (!s.recorded) {
    if (s.adoption?.ok) {
      return {
        id,
        status: 'info',
        title: `Editor files from v${s.installed} will be brought up to date at the next session start`,
      };
    }
    return {
      id,
      status: 'warn',
      title: `Editor files from v${s.installed} cannot be kept current automatically${
        s.adoption && !s.adoption.ok ? ` (${s.adoption.reason})` : ''
      }`,
      fix: `Run once: ${INIT}`,
    };
  }
  if (s.stuckLock) {
    return {
      id,
      status: 'warn',
      title: `Editor files: process ${s.stuckLock.pid ?? 'unknown'} has been updating them since ${s.stuckLock.at ?? 'an unknown time'}`,
      fix: 'If that process is stuck, stop it; the next session start finishes the update.',
    };
  }
  if (s.lastRefresh?.error) {
    return {
      id,
      status: 'warn',
      title: `Editor files: the last automatic refresh failed (${s.lastRefresh.error})`,
      fix: `Start a new session; if it happens again, run: ${INIT}`,
    };
  }
  const kept = s.lastRefresh?.kept ?? [];
  return {
    id,
    status: kept.length > 0 ? 'info' : 'ok',
    title:
      `Editor files: kept current automatically (v${s.installed})` +
      (kept.length > 0
        ? `; ${kept.length} left alone because you changed them: ${kept.slice(0, 3).join(', ')}${kept.length > 3 ? ', …' : ''}`
        : ''),
  };
}

export type MetricsState =
  | { state: 'off'; reason: string }
  | { state: 'refused'; reason: string; waiting: number }
  | { state: 'ready'; host: string; waiting: number; lastStored: Date | null };

const eventCount = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`;

/** Usage metrics: the MCP server sends events to a metrics server with an agent token. */
export function checkMetrics(metrics: MetricsState): Check {
  switch (metrics.state) {
    case 'off':
      return {
        id: 'metrics',
        status: 'info',
        title: `Usage metrics: off (${metrics.reason})`,
        fix: "Optional. Add TECH_LEAD_STACK_URL (your metrics server's address) and TECH_LEAD_API_KEY (an agent token from it that may send usage events) to ~/.tech-lead-stack/.env.",
      };
    case 'refused':
      return {
        id: 'metrics',
        status: 'fail',
        title: `Usage metrics: not recorded (${metrics.reason})${
          metrics.waiting > 0
            ? `. ${eventCount(metrics.waiting)} kept on this computer, sent once this is fixed`
            : ''
        }`,
        fix: 'Check TECH_LEAD_STACK_URL. If the token expired or may not send usage events, get a new one from your metrics server and put it in TECH_LEAD_API_KEY.',
      };
    case 'ready':
      return {
        id: 'metrics',
        status: 'ok',
        title: [
          `Usage metrics: on (sent to ${metrics.host})`,
          metrics.lastStored
            ? `last event stored ${metrics.lastStored.toLocaleString()}`
            : 'no event stored from this computer yet',
          ...(metrics.waiting > 0
            ? [`${eventCount(metrics.waiting)} waiting to be sent`]
            : []),
        ].join('; '),
      };
  }
}

export function checkSettingsFile(file: {
  path: string;
  exists: boolean;
  othersCanRead: boolean;
  /** The loader's own words when it could not read a settings file. */
  unreadable?: string;
  /** Set when the file's folder is a file instead. */
  folder?: string;
}): Check {
  if (file.folder) {
    return {
      id: 'settings-file',
      status: 'fail',
      title: `Settings file: ${file.path} cannot be created: ${file.folder} is a file, not a folder`,
      fix: `Move or rename that file, then run: ${INIT}`,
    };
  }
  if (file.unreadable) {
    const why = file.unreadable.match(/\((\w+)\)\.$/)?.[1] ?? 'error';
    return {
      id: 'settings-file',
      status: 'fail',
      title: `Settings file: ${file.path} could not be read (${why})`,
      fix: `No setting in it is used until this is fixed. Make it a plain file you can read, or remove it and run: ${INIT}`,
    };
  }
  if (!file.exists) {
    return {
      id: 'settings-file',
      status: 'info',
      title: `Settings file: ${file.path} not created yet`,
      fix: `Run: ${INIT}. It creates the file and asks for anything optional.`,
    };
  }
  if (file.othersCanRead) {
    return {
      id: 'settings-file',
      status: 'warn',
      title: `Settings file: ${file.path} can be read by other users on this computer`,
      fix: `It may hold API keys. Run: chmod 600 ${file.path}`,
    };
  }
  return {
    id: 'settings-file',
    status: 'ok',
    title: `Settings file: ${file.path}`,
  };
}

const versionParts = (v: string) =>
  v
    .replace(/^v/, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);

/** True when version a is the same as or newer than b ("v0.50.0", "0.43.1"). */
export function versionAtLeast(a: string, b: string): boolean {
  const [x, y] = [versionParts(a), versionParts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return true;
}

export function checkRtk({
  installed,
  pinned,
}: {
  installed: string | null;
  pinned: string;
}): Check {
  if (!installed) {
    return {
      id: 'rtk',
      status: 'info',
      title: 'RTK: not installed, optional',
      fix: `It cuts the tokens your assistant spends reading command output. Install it with: ${INIT} --rtk`,
    };
  }
  if (!versionAtLeast(installed, pinned)) {
    return {
      id: 'rtk',
      status: 'warn',
      title: `RTK ${installed} is older than the version this toolbox is tested with (${pinned.replace(/^v/, '')})`,
      fix: `Update it with: ${INIT} --rtk`,
    };
  }
  return {
    id: 'rtk',
    status: 'ok',
    title: `RTK ${installed} (saves tokens on command output)`,
  };
}

/** An installed hooks-only editor, or any editor with a read-guard adapter. */
export function checkHooks(e: {
  editor: string;
  label: string;
  installed: boolean;
  hooksOnly: boolean;
  adapter: boolean;
  present: boolean;
  /** An earlier --ide left it out. */
  leftOut?: boolean;
}): Check | null {
  if (!e.installed) return null;
  const id = `${e.editor}-hooks`;
  const manual = `hooks only; its MCP entry is added by hand (docs/editors/${e.editor}.md)`;
  if (!e.adapter)
    return e.hooksOnly
      ? { id, status: 'info', title: `${e.label}: ${manual}` }
      : null;
  const guard = e.present ? 'read guard installed' : 'read guard not installed';
  return {
    id,
    status: e.present ? 'ok' : 'info',
    title: `${e.label}: ${e.hooksOnly ? `${manual}; ` : ''}${guard}`,
    ...(e.present
      ? {}
      : { fix: `Run: ${e.leftOut ? initWith(e.editor) : INIT}` }),
  };
}

/**
 * The read guard script in its home, when an editor's hook runs it. `node` is
 * the path `init` recorded for the hook entries; `smoke` is why one test call
 * (an `ls`) failed, or null.
 */
export function checkGuard(g: {
  used: boolean;
  present: boolean;
  current: boolean;
  node: string | null;
  nodeFound: boolean;
  smoke: string | null;
}): Check | null {
  if (!g.used) return null;
  const fail = (title: string): Check => ({
    id: 'read-guard',
    status: 'fail',
    title: `Read guard: ${title}`,
    fix: `Run: ${INIT}`,
  });
  if (!g.present)
    return fail('its script is missing from ~/.tech-lead-stack/hooks');
  if (!g.node || !g.nodeFound)
    return fail(
      `the node it runs with is gone (${g.node ?? 'not recorded'}); until this is fixed its hooks do nothing, and Cursor blocks every read and shell call`
    );
  if (g.smoke) return fail(`its test call failed (${g.smoke})`);
  if (!g.current)
    return {
      id: 'read-guard',
      status: 'warn',
      title: 'Read guard: its script is from another release',
      fix: 'Restart your editor: the MCP server copies the new script when it starts',
    };
  return {
    id: 'read-guard',
    status: 'ok',
    title: 'Read guard: in place and answering',
  };
}

const MARK: Record<CheckStatus, string> = {
  ok: '✓',
  info: '·',
  warn: '!',
  fail: '✗',
};

/** Plain-text report for people. */
/** What the copy of old knowledge items into the store did (doctor runs it). */
export type KnowledgeCopyState =
  | { store: string; copied: number; incomplete: number; differ: string[] }
  | { error: string };

export function checkKnowledgeItems(s: KnowledgeCopyState): Check | null {
  const id = 'knowledge-items';
  if ('error' in s)
    return {
      id,
      status: 'warn',
      title: `Knowledge items: old items not copied (${s.error})`,
      fix: 'Set KI_HOME to an absolute folder you can write, or unset it to use ~/.knowledge-items.',
    };
  if (s.differ.length)
    return {
      id,
      status: 'warn',
      title: `Knowledge items: ${s.differ.length} differ between Antigravity's folder and the store, both kept: ${s.differ.join(', ')}`,
      fix: `Compare each with its copy in ${s.store} and keep the one you want there; tls reads only ${s.store}.`,
    };
  if (s.copied)
    return {
      id,
      status: 'ok',
      title: `Knowledge items: copied ${s.copied} from Antigravity's folders into ${s.store} (${s.incomplete} incomplete, copied as they are)`,
    };
  return null;
}

/** An editor whose agents can add knowledge items only through an MCP server. */
export interface KnowledgeEditor {
  label: string;
  /** Its MCP servers, name to entry text; null when it is not on this machine. */
  config: { servers: Record<string, string> } | 'unreadable' | null;
  /** The command (or steps) that adds the knowledge-items server. */
  add: string;
}

/** An entry that serves the knowledge-item tools: the standalone server or tls. */
const servesKnowledgeItems = ([name, entry]: [string, string]) =>
  name === 'knowledge-items' ||
  /knowledge-items|tech-lead-stack|mcp-server\.mjs/.test(entry);

/**
 * Editors whose agents cannot add knowledge items, since no MCP entry serves
 * the tools. Info, not a problem: items are optional. Such an agent could still
 * write the files by hand; the tools' text tells it not to.
 */
export function checkKnowledgeEditors(editors: KnowledgeEditor[]): Check[] {
  return editors.flatMap(({ label, config, add }): Check[] => {
    if (config === null) return [];
    const id = `knowledge-editor-${label.toLowerCase().replace(/\W+/g, '-')}`;
    if (config === 'unreadable')
      return [
        {
          id,
          status: 'warn',
          title: `${label}: its MCP settings could not be read, so whether it can add knowledge items is unknown`,
          fix: `Check that ${label}'s MCP settings file is valid.`,
        },
      ];
    if (Object.entries(config.servers).some(servesKnowledgeItems)) return [];
    return [
      {
        id,
        status: 'info',
        title: `${label}: no knowledge-items or tls MCP entry, so its agents cannot add knowledge items`,
        fix: `Only if you want them there: ${add}. Or connect tls itself (docs/agent-setup.md). See docs/knowledge-items.md.`,
      },
    ];
  });
}

export function formatReport(version: string, checks: Check[]): string {
  const lines = [`Tech-Lead Stack doctor (v${version})`, ''];
  for (const c of checks) {
    lines.push(`${MARK[c.status]} ${c.title}`);
    if (c.fix && c.status !== 'ok') lines.push(`    → ${c.fix}`);
  }
  const problems = checks.filter(
    (c) => c.status === 'fail' || c.status === 'warn'
  );
  lines.push(
    '',
    problems.length === 0
      ? 'Everything needed is in place. Lines marked · are optional extras.'
      : `${problems.length} thing(s) to fix: the lines marked ! or ✗ above.`
  );
  return lines.join('\n');
}

export const hasFailure = (checks: Check[]) =>
  checks.some((c) => c.status === 'fail');
