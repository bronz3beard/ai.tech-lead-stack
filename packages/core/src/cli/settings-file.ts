/**
 * ~/.tech-lead-stack/.env: the one settings file for npx installs. The MCP
 * server reads it (mcp-server/config.ts); init creates it and fills in the
 * answers people give. Pure text in, text out, so it is easy to test, apart
 * from `folderIsFile`, which looks at the disk.
 */
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { resolveEventsUrl } from '../mcp-server/event-client.js';

export const SETTINGS_TEMPLATE = `# Tech-Lead Stack settings. Every editor on this computer uses this file.
# A value in an editor's MCP "env" block wins over this file, for that editor.
# Keep it private: it may hold API keys. Lines starting with # are ignored.

# Usage metrics: your metrics server's address, and an agent token from it that
# may send usage events.
# TECH_LEAD_STACK_URL=""
# TECH_LEAD_API_KEY=""

# Local usage log: one line per skill you use, kept only on this computer, in
# ~/.tech-lead-stack/usage.jsonl. Off unless TLS_USAGE_LOG is 1. Set
# TLS_USAGE_LOG_PROJECT to 1 to add the project's name to each line, and
# TLS_USAGE_LOG_FILE to keep the log in another file.
# TLS_USAGE_LOG=""
# TLS_USAGE_LOG_PROJECT=""
# TLS_USAGE_LOG_FILE=""

# Two-model reflexion loop: needs both keys.
# ANTHROPIC_API_KEY=""
# GEMINI_API_KEY=""

# The repository skills file issues on (owner/name). A TLS_REPO in a project's
# .env wins; with neither, the project's git origin is used.
# TLS_REPO=""
`;

/**
 * The folder of `settingsFile` when a file is in its place, else null. Nothing
 * can be kept in it then: init, doctor and uninstall stop or say so.
 */
export function folderIsFile(settingsFile: string): string | null {
  const folder = path.dirname(settingsFile);
  return fs.existsSync(folder) && !fs.statSync(folder).isDirectory()
    ? folder
    : null;
}

/** What init and uninstall say on stderr, before they stop, in that case. */
export const folderIsFileSaid = (folder: string, command: string) =>
  `${folder} is a file, not a folder. The toolbox keeps your settings file and install record in that folder: move or rename that file, then run ${command} again.`;

/** The questions init asks, in order. Every one is optional. */
export const SETTING_QUESTIONS = [
  {
    name: 'TECH_LEAD_STACK_URL',
    question:
      "Usage metrics: your metrics server's address (https://…), or press Enter to skip",
    secret: false,
    // The event client's own rule: https, or http only for this machine.
    schema: z.string().refine((url) => 'url' in resolveEventsUrl(url), {
      message: 'It must start with https:// (http:// only for localhost).',
    }),
  },
  {
    name: 'TECH_LEAD_API_KEY',
    question:
      'Usage metrics: paste an agent token from your metrics server, or press Enter to skip',
    secret: true,
    schema: z
      .string()
      .regex(/^tls_\S+$/, 'An agent token starts with tls_ and has no spaces.'),
  },
  {
    name: 'ANTHROPIC_API_KEY',
    question:
      'Two-model reflexion loop: paste your Anthropic API key, or press Enter to skip',
    secret: true,
    schema: z
      .string()
      .regex(/^[^\s"]{20,}$/, 'That does not look like an API key.'),
  },
  {
    name: 'GEMINI_API_KEY',
    question:
      'Two-model reflexion loop: paste your Gemini API key, or press Enter to skip',
    secret: true,
    schema: z
      .string()
      .regex(/^[^\s"]{20,}$/, 'That does not look like an API key.'),
  },
  {
    name: 'TLS_USAGE_LOG',
    question:
      'Local usage log: type 1 to keep a list of the skills you use, on this computer only, or press Enter to skip',
    secret: false,
    schema: z.string().regex(/^1$/, 'Type 1 to turn it on.'),
  },
] as const;

const assignment = (name: string) => new RegExp(`^\\s*${name}\\s*=`, 'm');

/** Names that have a value in the file (commented-out lines don't count). */
export function assignedNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const [, name] of text.matchAll(
    /^\s*([A-Z][A-Z0-9_]*)\s*=\s*"?[^"\s]/gm
  )) {
    names.add(name);
  }
  return names;
}

/**
 * Adds values for names the file does not set yet: fills the commented
 * placeholder (`# NAME=""`) where there is one, otherwise appends. Never
 * changes a value that is already set.
 */
export function withSettings(
  text: string,
  values: Record<string, string>
): string {
  let result = text;
  for (const [name, value] of Object.entries(values)) {
    if (assignedNames(result).has(name)) continue;
    const line = `${name}="${value}"`;
    const placeholder = new RegExp(`^#\\s*${name}=.*$`, 'm');
    // A function: in a string, `$&` and `$$` would not stay as written.
    if (placeholder.test(result)) {
      result = result.replace(placeholder, () => line);
    } else if (assignment(name).test(result)) {
      // An empty assignment (NAME="") counts as unset; fill it in place.
      result = result.replace(
        new RegExp(`^\\s*${name}\\s*=.*$`, 'm'),
        () => line
      );
    } else {
      result = `${result.replace(/\n*$/, '\n')}${line}\n`;
    }
  }
  return result;
}
