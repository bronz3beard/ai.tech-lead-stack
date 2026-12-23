/**
 * The other Claude Code profiles on this machine, for the one thing profiles
 * can share that `init` removes: the /tls:* command files. Claude Code keeps no
 * list of profiles, so they are looked for where they are usually kept.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { usedIn } from './editors/index.mjs';
import { claudeConfigFile } from './targets.mjs';

const realpath = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};

/**
 * Every profile found but the one in use, as [{ dir, config, howToRun }]. Told
 * apart by config file, not by folder: CLAUDE_CONFIG_DIR=~/.claude is another
 * profile than the default one, in the same folder.
 */
function otherProfiles(home) {
  const main = path.join(home, '.claude');
  const beside = fs
    .readdirSync(home, { withFileTypes: true })
    .filter((e) => e.name.startsWith('.claude') && !e.isFile())
    .map((e) => path.join(home, e.name));
  const setUpBefore = usedIn(home)
    .filter((file) => path.basename(file) === 'settings.json')
    .map((file) => path.dirname(file));
  const found = [
    {
      dir: main,
      config: path.join(home, '.claude.json'),
      howToRun: 'without CLAUDE_CONFIG_DIR',
    },
    ...[...new Set([...beside, ...setUpBefore])].map((dir) => ({
      dir,
      config: path.join(dir, '.claude.json'),
      howToRun: `with CLAUDE_CONFIG_DIR="${dir}"`,
    })),
  ];
  const inUse = realpath(claudeConfigFile());
  return found.filter(({ config }) => {
    const file = realpath(config);
    return file !== null && file !== inUse;
  });
}

/** Whether a config has `server`, for every project or for one, and no replacement. */
function needsCommands({ config, server, isReplaced }) {
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(config, 'utf8')) ?? {};
  } catch {
    return true; // it cannot be read, so it may still need them
  }
  if (isReplaced(settings)) return false;
  return [settings, ...Object.values(settings.projects ?? {})].some(
    (scope) => scope?.mcpServers?.[server]
  );
}

/**
 * The other profiles whose /tls:* commands are the files in
 * ~/.claude/commands/tls, calling the toolbox through `server`: they see that
 * folder, have that server, and `isReplaced(config)` is false (it says whether
 * a config has a server whose prompts take the files' place).
 */
export function profilesUsingCommands({
  server,
  isReplaced,
  home = os.homedir(),
}) {
  const commands = (dir) => realpath(path.join(dir, 'commands', 'tls'));
  const shared = commands(path.join(home, '.claude'));
  if (shared === null) return [];
  return otherProfiles(home).filter(
    ({ dir, config }) =>
      commands(dir) === shared && needsCommands({ config, server, isReplaced })
  );
}
