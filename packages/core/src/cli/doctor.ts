/**
 * `tech-lead-stack doctor`: a health check. It reads settings files and editor
 * configs, asks the metrics server whether the agent token may send usage events (a
 * check that stores nothing), and changes nothing except one thing the server
 * also does at start: it copies old Antigravity knowledge items into the store. `--json` prints the same checks for an AI assistant to read.
 */
import '../mcp-server/config.js';

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { readManifest, sourceOf } from '../install/copies.mjs';
import { guardFacts, hookEditorFacts } from '../install/editors/index.mjs';
import { pendingUpgradeNote } from '../lib/install-record.js';
import { repoRoot, settingsError } from '../mcp-server/config.js';
import { lockHolder } from '../install/lock.mjs';
import { adoptLegacy } from '../install/refresh.mjs';
import { RTK_VERSION } from '../install/rtk-pin.mjs';
import {
  checkEventsToken,
  resolveEventsUrl,
} from '../mcp-server/event-client.js';
import { outboxFor } from '../mcp-server/event-outbox.js';
import {
  type Check,
  type MetricsState,
  type EditorFilesState,
  type KnowledgeCopyState,
  type KnowledgeEditor,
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
  checkPlatform,
  checkRtk,
  checkSettingsFile,
  formatReport,
  hasFailure,
} from './doctor-checks.js';
import { readEditors } from './editor-config.js';
import { decideChoices, recordedChoices } from './init-choices.js';
import { resolveKiHome } from 'knowledge-items';
import { copyOldKnowledgeItems } from '../lib/ki/ki-copy.js';
import { folderIsFile } from './settings-file.js';

const run = promisify(execFile);

/** The same settings and URL rules the MCP server's event client uses. */
async function probeMetrics(): Promise<MetricsState> {
  const resolved = resolveEventsUrl(process.env.TECH_LEAD_STACK_URL?.trim());
  if ('off' in resolved) return { state: 'off', reason: resolved.off };
  const token = process.env.TECH_LEAD_API_KEY?.trim();
  if (!token) return { state: 'off', reason: 'TECH_LEAD_API_KEY is not set' };
  const checked = await checkEventsToken({ url: resolved.url, token });
  const outbox = outboxFor(resolved.url);
  const waiting = (await outbox.waiting()).length;
  return checked.ok
    ? {
        state: 'ready',
        host: new URL(resolved.url).host,
        waiting,
        lastStored: await outbox.lastStored(),
      }
    : { state: 'refused', reason: checked.reason, waiting };
}

async function rtkVersion(): Promise<string | null> {
  try {
    const { stdout } = await run('rtk', ['--version'], { timeout: 5000 });
    return stdout.trim().split(/\s+/).pop() ?? null;
  } catch {
    return null;
  }
}

function settingsFile() {
  const file = path.join(os.homedir(), '.tech-lead-stack', '.env');
  const folder = folderIsFile(file);
  if (folder)
    return { path: file, exists: false, othersCanRead: false, folder };
  if (!fs.existsSync(file))
    return { path: file, exists: false, othersCanRead: false };
  // Windows has no Unix permission bits to check.
  const othersCanRead =
    process.platform !== 'win32' && (fs.statSync(file).mode & 0o077) !== 0;
  return { path: file, exists: true, othersCanRead };
}

export async function collectChecks(version: string): Promise<Check[]> {
  // The editors and the choices as init sees them, so both say the same.
  const states = readEditors();
  const hookFacts = hookEditorFacts();
  const { behindGateway, editors: chosen } = decideChoices({
    asked: {},
    recorded: recordedChoices(readManifest()),
    states,
    guarded: hookFacts.filter((h) => h.present).map((h) => h.editor),
  });
  const leftOut = (editor: string) =>
    chosen !== 'auto' && !chosen.includes(editor);
  const editors = states.map((s) =>
    checkEditor(
      {
        ...s,
        behindGateway: behindGateway !== null,
        leftOut: leftOut(s.editor) ? s.editor : undefined,
      },
      s.config
    )
  );
  const hooks = hookFacts.map((h) =>
    checkHooks({ ...h, leftOut: leftOut(h.editor) })
  );

  return [
    checkNode(process.version),
    checkPlatform(process.platform),
    checkSettingsFile({ ...settingsFile(), unreadable: settingsError }),
    ...checkFeatures(process.env),
    checkMetrics(await probeMetrics()),
    ...editors,
    checkAnyEditor([...editors, ...hooks]),
    ...hooks,
    checkGuard(await guardFacts()),
    checkRtk({ installed: await rtkVersion(), pinned: RTK_VERSION }),
    checkCopies(await editorFilesState(version)),
    checkProjectLink(linkedToolboxAi(process.cwd())),
    checkUpgradeNote(await pendingUpgradeNote()),
    checkKnowledgeItems(await knowledgeCopy()),
    ...checkKnowledgeEditors(knowledgeEditors()),
  ].filter((c): c is Check => c !== null);
}

/** The toolbox .ai folder that `dir`/.ai is a link to, or null. */
function linkedToolboxAi(dir: string): string | null {
  const ai = path.join(dir, '.ai');
  try {
    if (!fs.lstatSync(ai).isSymbolicLink()) return null;
    const target = fs.realpathSync(ai);
    return fs.existsSync(path.join(target, 'agent-surfaces.json'))
      ? target
      : null;
  } catch {
    return null;
  }
}

/**
 * Runs the same copy as server start; a failure is a check, not a crash. Only
 * real conflicts are named: an item edited in the store after it was copied
 * (`storeNewer`) is not one.
 */
async function knowledgeCopy(): Promise<KnowledgeCopyState> {
  try {
    const store = resolveKiHome();
    const report = await copyOldKnowledgeItems({ home: store });
    return {
      store,
      copied: report.copied.length,
      incomplete: report.incomplete.length,
      differ: report.conflicts,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** MCP servers in a JSON settings file (`mcpServers`), as entry text. */
function jsonServers(file: string): KnowledgeEditor['config'] {
  if (!fs.existsSync(file)) return { servers: {} };
  try {
    const servers = JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers ?? {};
    return {
      servers: Object.fromEntries(
        Object.entries(servers).map(([name, s]) => [name, JSON.stringify(s)])
      ),
    };
  } catch {
    return 'unreadable';
  }
}

/** Codex's `[mcp_servers.<name>]` tables in config.toml, as entry text. */
function codexServers(file: string): KnowledgeEditor['config'] {
  if (!fs.existsSync(file)) return { servers: {} };
  const servers: Record<string, string> = {};
  let current: string | undefined;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const header = line.match(/^\s*\[([^\]]*)\]/)?.[1];
    if (header !== undefined)
      current = header.match(/^mcp_servers\.("?)([^".]+)\1/)?.[2];
    if (current) servers[current] = (servers[current] ?? '') + line + '\n';
  }
  return { servers };
}

/** Editors whose agents add knowledge items only through an MCP entry. */
function knowledgeEditors(): KnowledgeEditor[] {
  const home = os.homedir();
  const server =
    'knowledge-items node /path/to/knowledge-items/dist/mcp-server.js';
  const found = (dir: string, config: () => KnowledgeEditor['config']) =>
    fs.existsSync(path.join(home, dir)) ? config() : null;
  return [
    {
      label: 'Codex',
      config: found('.codex', () =>
        codexServers(path.join(home, '.codex', 'config.toml'))
      ),
      add: `codex mcp add ${server.replace(' node', ' -- node')}`,
    },
    {
      label: 'Gemini CLI',
      config: found('.gemini/settings.json', () =>
        jsonServers(path.join(home, '.gemini', 'settings.json'))
      ),
      add: `gemini mcp add --scope user ${server}`,
    },
    {
      label: 'Antigravity',
      config: found('.gemini/antigravity', () =>
        jsonServers(path.join(home, '.gemini/antigravity/mcp_config.json'))
      ),
      add: 'in Antigravity, Settings → MCP, add a server named knowledge-items that runs node /path/to/knowledge-items/dist/mcp-server.js',
    },
    {
      label: 'Antigravity IDE',
      config: found('.gemini/antigravity-ide', () =>
        jsonServers(path.join(home, '.gemini/antigravity-ide/mcp_config.json'))
      ),
      add: 'in the Antigravity IDE, Settings → MCP, add a server named knowledge-items that runs node /path/to/knowledge-items/dist/mcp-server.js',
    },
    {
      label: 'Antigravity CLI (agy)',
      config: found('.gemini/antigravity-cli', () =>
        jsonServers(path.join(home, '.gemini/antigravity-cli/mcp_config.json'))
      ),
      add: `agy mcp add ${server}`,
    },
  ];
}

/** A refresh takes well under a second; this long means something is stuck. */
const STUCK_LOCK_MS = 60_000;

/** Facts for checkCopies: the install record, its refresh, and the lock. */
async function editorFilesState(running: string): Promise<EditorFilesState> {
  const record = readManifest();
  const legacy = !record.surfaces && Object.keys(record.files).length > 0;
  let adoption: EditorFilesState['adoption'] = null;
  if (legacy && (await sourceOf(repoRoot)).kind !== 'npm') {
    // Same rule as the refresh: only the npm package takes over these.
    adoption = {
      ok: false,
      reason:
        'this toolbox runs from a clone; only the npm package takes over an install made by init',
    };
  } else if (legacy) {
    const result = await adoptLegacy({ record }); // reads only
    adoption = result.surfaces
      ? { ok: true }
      : { ok: false, reason: result.reason ?? 'unknown' };
  }
  const holder = await lockHolder();
  const heldFor = holder?.at ? Date.now() - Date.parse(holder.at) : 0;
  return {
    installed: record.version,
    running,
    recorded: Array.isArray(record.surfaces),
    packsRecorded: record.packs !== null,
    adoption,
    autoRefresh: process.env.TLS_AUTO_REFRESH !== '0',
    lastRefresh: record.lastRefresh,
    stuckLock:
      holder?.alive && heldFor > STUCK_LOCK_MS
        ? { pid: holder.pid, at: holder.at }
        : null,
  };
}

/** Prints the report and returns the process exit code. */
export async function runDoctor({
  args,
  version,
}: {
  args: string[];
  version: string;
}): Promise<number> {
  const checks = await collectChecks(version);
  if (args.includes('--json')) {
    console.log(
      JSON.stringify({ version, ok: !hasFailure(checks), checks }, null, 2)
    );
  } else {
    console.log(formatReport(version, checks));
  }
  return hasFailure(checks) ? 1 : 0;
}
