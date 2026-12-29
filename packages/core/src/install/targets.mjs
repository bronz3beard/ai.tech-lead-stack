/**
 * Single source of truth for everything install.sh writes.
 *
 * Both the installer and the cleaner read this. Before it existed each script
 * hardcoded its own list, so cleanup drifted four adapters behind the installer
 * and left slash commands and MCP registrations behind after an uninstall.
 *
 * Adding a new IDE adapter means adding one entry here, not editing two scripts.
 */

import os from 'node:os';
import path from 'node:path';

const home = os.homedir();
const isMac = process.platform === 'darwin';

/**
 * The Claude Code profile in use: the folder CLAUDE_CONFIG_DIR names, else
 * ~/.claude. Read at each call, so a changed environment is followed.
 */
export const claudeProfileDir = () =>
  process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');

/**
 * The file a profile keeps its MCP servers in. The default profile's is beside
 * its folder (~/.claude.json); one named by CLAUDE_CONFIG_DIR has it inside.
 */
export const claudeConfigFile = () =>
  process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
    : path.join(home, '.claude.json');

/** VS Code-family roots that may host a Cline install. */
const vscodeVariants = ['Code', 'Code - Insiders', 'VSCodium', 'Cursor'];
const vscodeBase = isMac
  ? path.join(home, 'Library', 'Application Support')
  : path.join(home, '.config');

/**
 * Global targets: written once, serve every linked project. Cleaning these is
 * opt-in (`--global`) precisely because one install serves many projects, so
 * removing a single project must never unregister the machine.
 *
 * kind:
 *   'mcp-entry' — a JSON file with an mcpServers map; remove our key only.
 *   'yaml-entry' — Continue's YAML config with an mcpServers list; remove our
 *                  item only (see continue-config.mjs).
 *   'directory' — generated output we own entirely; safe to delete.
 *   'glob-dir'  — a directory whose matching files we own.
 *   'rc-alias'  — a line appended to a shell rc file.
 *
 * Editor entries (mcp-entry, yaml-entry) also carry:
 *   editor      — the name `--ide` and `init` use for it;
 *   installedIf — a path that exists once the editor is installed. The config
 *                 file itself may not exist until something is configured.
 */
export const globalTargets = [
  {
    // One folder whatever the profile: the record and the refresh name it, and
    // profiles that want these files link their own `commands` folder to it.
    id: 'claude-code-commands',
    label: 'Claude Code slash commands',
    kind: 'directory',
    path: path.join(home, '.claude', 'commands', 'tls'),
  },
  {
    id: 'claude-code-mcp',
    label: 'Claude Code MCP registration',
    kind: 'mcp-entry',
    editor: 'claude-code',
    path: claudeConfigFile(),
    installedIf: claudeProfileDir(),
  },
  {
    id: 'claude-desktop-mcp',
    label: 'Claude Desktop MCP registration',
    kind: 'mcp-entry',
    editor: 'claude-desktop',
    path: isMac
      ? path.join(
          home,
          'Library',
          'Application Support',
          'Claude',
          'claude_desktop_config.json'
        )
      : path.join(home, '.config', 'Claude', 'claude_desktop_config.json'),
    installedIf: isMac
      ? path.join(home, 'Library', 'Application Support', 'Claude')
      : path.join(home, '.config', 'Claude'),
  },
  {
    id: 'cursor-mcp',
    label: 'Cursor MCP registration',
    kind: 'mcp-entry',
    editor: 'cursor',
    path: path.join(home, '.cursor', 'mcp.json'),
    installedIf: path.join(home, '.cursor'),
  },
  {
    id: 'cursor-skills',
    label: 'Cursor skills',
    kind: 'glob-dir',
    path: path.join(home, '.cursor', 'skills'),
    ownedIf: 'symlink',
  },
  {
    id: 'continue-mcp',
    label: 'Continue MCP registration',
    kind: 'yaml-entry',
    editor: 'continue',
    path: path.join(home, '.continue', 'config.yaml'),
    installedIf: path.join(home, '.continue'),
  },
  {
    id: 'continue-prompts',
    label: 'Continue prompt symlinks',
    kind: 'glob-dir',
    path: path.join(home, '.continue', 'prompts'),
    ownedIf: 'symlink',
  },
  {
    id: 'gemini-mcp',
    label: 'Gemini (CLI/Desktop) MCP registration',
    kind: 'mcp-entry',
    editor: 'gemini',
    path: path.join(home, '.gemini', 'settings.json'),
    installedIf: path.join(home, '.gemini'),
  },
  ...vscodeVariants.map((variant) => {
    const storage = path.join(
      vscodeBase,
      variant,
      'User',
      'globalStorage',
      'saoudrizwan.claude-dev'
    );
    return {
      id: `cline-mcp-${variant.toLowerCase().replace(/\W+/g, '-')}`,
      label: `Cline MCP registration (${variant})`,
      kind: 'mcp-entry',
      editor: 'cline',
      path: path.join(storage, 'settings', 'cline_mcp_settings.json'),
      installedIf: storage,
    };
  }),
  {
    id: 'zshrc-alias',
    label: 'rtk alias in ~/.zshrc',
    kind: 'rc-alias',
    path: path.join(home, '.zshrc'),
  },
  {
    id: 'bashrc-alias',
    label: 'rtk alias in ~/.bashrc',
    kind: 'rc-alias',
    path: path.join(home, '.bashrc'),
  },
];

/**
 * Project targets: written inside the linked repository. These are what the
 * default (project-only) clean removes.
 *
 * kind:
 *   'symlink'  — only removed when it is actually a symlink.
 *   'copy'     — a file copied from the stack; removed when it still matches
 *                the shipped original, so local edits are never destroyed.
 *   'rtk'      — created by an older `rtk init`.
 *   'keep'     — written by a program the installer runs, never by us: named in
 *                the report, never removed.
 *
 * A link, whatever its kind, is removed only when it points into a toolbox
 * (scripts/toolbox-link.mjs): a project can have its own link of that name.
 */
export const projectTargets = [
  // An older install linked the whole .ai folder.
  { id: 'ai', label: '.ai', kind: 'symlink', path: '.ai' },
  // scripts/link-project.sh: what runs from the project, inside its own .ai.
  {
    id: 'ai-rtk-run',
    label: '.ai/rtk-run',
    kind: 'symlink',
    path: '.ai/rtk-run',
  },
  {
    id: 'ai-policies',
    label: '.ai/policies',
    kind: 'symlink',
    path: '.ai/policies',
  },
  { id: 'ai-hooks', label: '.ai/hooks', kind: 'symlink', path: '.ai/hooks' },
  { id: 'agents', label: '.agents', kind: 'symlink', path: '.agents' },
  { id: 'agents-md', label: 'AGENTS.md', kind: 'symlink', path: 'AGENTS.md' },
  { id: 'rtk-dir', label: '.rtk', kind: 'keep', path: '.rtk' },
  { id: 'rtk-json', label: 'rtk.json', kind: 'rtk', path: 'rtk.json' },
  {
    id: 'pr-template',
    label: '.github/PULL_REQUEST_TEMPLATE.md',
    kind: 'copy',
    path: '.github/PULL_REQUEST_TEMPLATE.md',
    source: 'templates/PULL_REQUEST_TEMPLATE.md',
  },
];

/** Directories that should be removed only once they are empty. */
export const pruneIfEmpty = ['.github/workflows', '.github', '.ai'];

/** The alias line install.sh appends to shell rc files. */
export function aliasLine(sourceDir) {
  return `alias rtk='${sourceDir}/scripts/rtk-run.sh'`;
}
