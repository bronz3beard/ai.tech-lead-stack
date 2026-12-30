#!/usr/bin/env node
/**
 * Entry point of the `tech-lead-stack` command (built to dist/mcp-server.mjs,
 * the file every existing editor config already starts).
 *
 * With no arguments it is the MCP server, exactly as before, so no existing
 * setup changes. Subcommands are loaded only when asked for, so the server
 * never runs their code and they never start the server.
 */
import { packageVersion } from '../install/version.mjs';

const USAGE = `Usage: tech-lead-stack [command]

  (no command)   Start the MCP server. This is what your editor runs.
  init           Connect the toolbox to your editors and create your settings
                 file. Shows the plan and asks once before changing anything.
                   --yes            accept the recommended choices, no questions
                   --dry-run        only show what would change
                   --ide <list>     only these editors, e.g. cursor,claude-code
                   --behind-gateway write no tools entry: you put the
                                    toolbox behind your gateway yourself
                   --no-rtk         leave RTK alone
                   --no-project     don't copy workflows into this project
                   --usage-log      keep a list of the skills you use, on
                                    this computer only
                   --design --pm --hr  also install that pack (design and UI,
                                    product managers, recruiting). On a
                                    computer that is set up, each one adds its
                                    pack and asks nothing.
                 A later init keeps --ide, --behind-gateway and --no-rtk, and
                 says so. To go back: --ide auto, --no-behind-gateway, --rtk.
                 From a clone, --ide and --no-rtk count for that run only.
  mcp-entry      Print the MCP server entry that starts the toolbox, to put
                 behind your gateway. Add --json for the entry alone.
  doctor         Check your setup. Changes no setting and no editor. It only
                 copies old Antigravity knowledge items, if there are any, into
                 your knowledge items folder. Add --json for AI assistants.
  uninstall      Undo what init did. Shows what it would remove; add --apply
                 to remove it. Your settings file and RTK are kept.
  usage          Sum up the local usage log: totals, the most-used skills and
                 the ones never used. Add --days <n> for the last n days only.
  continuity     Handover and resume records for the project in this folder,
                 kept in your private handover repository. Reads the project
                 repository only and never pushes. "continuity help" lists
                 its commands.
  repo           Print your project's repository (owner/name): TLS_REPO in
                 the project's .env, then in your settings, then git origin.
                 Exit 1 when none is found, 2 when TLS_REPO is not owner/name.
  tool <name>    Run a script that a skill needs, with the arguments after its
                 name: ai-impact-baseline, check-design-budgets, check-slice,
                 check-story, delivery-forecast, eval-harness or slice-baseline.
  --version      Print the version.
  help           Show this message.`;

const [command, ...args] = process.argv.slice(2);

switch (command) {
  case undefined:
  case 'mcp':
    await import('../mcp-server/index.js');
    break;
  case 'init': {
    const { runInit } = await import('./init.js');
    process.exitCode = await runInit({ args, version: await packageVersion() });
    break;
  }
  case 'mcp-entry': {
    const { runMcpEntry } = await import('./mcp-entry.js');
    process.exitCode = runMcpEntry({ args, version: await packageVersion() });
    break;
  }
  case 'uninstall': {
    const { runUninstall } = await import('./uninstall.js');
    process.exitCode = await runUninstall({ args });
    break;
  }
  case 'doctor': {
    const { runDoctor } = await import('./doctor.js');
    process.exitCode = await runDoctor({
      args,
      version: await packageVersion(),
    });
    break;
  }
  case 'continuity': {
    // Loads ~/.tech-lead-stack/.env, where TLS_HANDOVER_STORE usually lives.
    const { settingsError } = await import('../mcp-server/config.js');
    if (settingsError) {
      console.error(settingsError);
      process.exitCode = 1;
      break;
    }
    const { runContinuity } = await import('./continuity.js');
    process.exitCode = runContinuity({
      args,
      env: process.env,
      cwd: process.cwd(),
    });
    break;
  }
  case 'repo': {
    // Loads ~/.tech-lead-stack/.env, where your TLS_REPO setting may live.
    const { settingsError } = await import('../mcp-server/config.js');
    if (settingsError) {
      console.error(settingsError);
      process.exitCode = 1;
      break;
    }
    const { runRepo } = await import('./repo.js');
    process.exitCode = await runRepo({ env: process.env, cwd: process.cwd() });
    break;
  }
  case 'usage': {
    // Loads ~/.tech-lead-stack/.env, where TLS_USAGE_LOG_FILE may be set.
    const { repoRoot, settingsError } = await import('../mcp-server/config.js');
    if (settingsError) {
      console.error(settingsError);
      process.exitCode = 1;
      break;
    }
    const { runUsage } = await import('./usage.js');
    process.exitCode = await runUsage({
      args,
      env: process.env,
      root: repoRoot,
    });
    break;
  }
  case 'tool': {
    const { runTool } = await import('./tool.js');
    process.exitCode = await runTool({ args });
    break;
  }
  case '--version':
  case '-v':
    console.log(await packageVersion());
    break;
  case 'help':
  case '--help':
  case '-h':
    console.log(USAGE);
    break;
  default:
    console.error(`Unknown command "${command}".\n\n${USAGE}`);
    process.exitCode = 2;
}
