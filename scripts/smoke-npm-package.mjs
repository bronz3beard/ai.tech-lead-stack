#!/usr/bin/env node
/**
 * @file smoke-npm-package.mjs
 * @description Proves a packed `tech-lead-stack` tarball works before it is
 * published: installs it into an empty folder, starts the MCP server through
 * `npx` with no database or API keys, and checks it completes the MCP
 * handshake and serves a bundled skill. Then it runs doctor, a shipped script,
 * and the commands that the served eval-harness skill gives, in a project set up
 * with `init`. Exits non-zero on any failure.
 * Usage: node scripts/smoke-npm-package.mjs <path/to/tech-lead-stack-x.y.z.tgz>
 */

import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const TIMEOUT_MS = 30_000;
const EXPECTED_SKILL = 'ask';

/** Minimal newline-delimited JSON-RPC client over the server's stdio. */
function connect(child) {
  const pending = new Map();
  let buffer = '';
  let nextId = 1;
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      pending.get(message.id)?.(message);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(
        () => reject(new Error(`No response to ${method}`)),
        TIMEOUT_MS
      );
      pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error)
          reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      send({ jsonrpc: '2.0', id, method, params });
    });
  return { request, notify: (method) => send({ jsonrpc: '2.0', method }) };
}

const toolText = (result) => result.content.map((part) => part.text).join('\n');

async function smoke(tarball) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-smoke-'));
  const npm = (...args) =>
    execFileSync('npm', args, {
      cwd: dir,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  npm('init', '-y');
  npm('install', '--no-audit', '--no-fund', path.resolve(tarball));

  const shipped = path.join(dir, 'node_modules/tech-lead-stack/.ai');
  const readable = fs
    .readdirSync(shipped, { recursive: true })
    .filter((file) => /^(pm-|hr-)?skills\//.test(file));
  if (readable.length > 0 || !fs.existsSync(path.join(shipped, 'skills.pack')))
    throw new Error(`The package ships readable skills: ${readable[0]}`);
  if (!fs.existsSync(path.join(shipped, '../hooks/read-guard.mjs')))
    throw new Error('The package lacks hooks/read-guard.mjs');

  // `init` writes editor settings: never into the home folder of whoever runs this.
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  // A clean environment: no model keys, no pointer back to a checkout.
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) =>
          !/API_KEY|TECH_LEAD_STACK_ROOT|REPO_ROOT|CLAUDE_CONFIG_DIR/.test(key)
      )
    ),
    HOME: home,
    // Empty, not absent: the settings file must not send this test's event.
    TECH_LEAD_STACK_URL: '',
    // Only the installed tarball may answer, never the published version.
    npm_config_offline: 'true',
  };
  const child = spawn('npx', ['--no-install', 'tech-lead-stack'], {
    cwd: dir,
    env,
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  const exited = new Promise((_, reject) =>
    child.on('exit', (code) =>
      reject(
        new Error(`Server exited with code ${code}:\n${stderr.slice(-2000)}`)
      )
    )
  );

  try {
    const { request, notify } = connect(child);
    const loadSkill = async (skillName) => {
      const skill = await request('tools/call', {
        name: 'get_skills',
        arguments: {
          skillName,
          projectName: 'smoke',
          model: 'smoke',
          agent: 'smoke',
        },
      });
      if (skill.isError || !toolText(skill).includes(`name: ${skillName}`)) {
        throw new Error(`get_skills did not return the "${skillName}" skill.`);
      }
      return toolText(skill);
    };
    const run = async () => {
      await request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'smoke-npm-package', version: '1' },
      });
      notify('notifications/initialized');
      const listed = await request('tools/call', {
        name: 'list_skills',
        arguments: {},
      });
      if (!new RegExp(`^- ${EXPECTED_SKILL} `, 'm').test(toolText(listed))) {
        throw new Error(
          `list_skills does not include the bundled "${EXPECTED_SKILL}" skill.`
        );
      }
      await loadSkill(EXPECTED_SKILL);
      return loadSkill('eval-harness');
    };
    const harnessSkill = await Promise.race([run(), exited]);

    // The same command with a subcommand must run it instead of the server.
    const report = JSON.parse(
      execFileSync(
        'npx',
        ['--no-install', 'tech-lead-stack', 'doctor', '--json'],
        {
          cwd: dir,
          env,
          encoding: 'utf8',
        }
      )
    );
    if (!report.checks?.some((check) => check.id === 'node')) {
      throw new Error(
        '`tech-lead-stack doctor --json` did not report its checks.'
      );
    }
    // A shipped script must run from the installed package.
    const forecast = execFileSync(
      'npx',
      ['--no-install', 'tech-lead-stack', 'tool', 'delivery-forecast'].concat([
        '--weekly',
        '5,5,5,5,5',
        '--scope',
        'a:5-5',
        '--start',
        '2026-12-21',
      ]),
      { cwd: dir, env, encoding: 'utf8' }
    );
    if (!forecast.includes('| a | 2026-12-28 (1 week) |')) {
      throw new Error(
        '`tech-lead-stack tool delivery-forecast` gave no dates.'
      );
    }
    // The commands of the served skill must work in a project that `init` set
    // up, here one with no JavaScript in it.
    const goProject = path.join(dir, 'go-project');
    fs.mkdirSync(path.join(goProject, '.git'), { recursive: true });
    fs.writeFileSync(path.join(goProject, 'go.mod'), 'module example.com/a\n');
    fs.writeFileSync(
      path.join(goProject, 'chat.go'),
      'package main\n\nimport "github.com/openai/openai-go"\n\nfunc ask(client openai.Client) {\n\tclient.Chat.Completions.New(nil, openai.ChatCompletionNewParams{})\n}\n'
    );
    const inProject = (command) =>
      execFileSync('bash', ['-c', command], {
        cwd: goProject,
        env: { ...env, LOCAL_MODEL_CLASS: 'small' },
        encoding: 'utf8',
      });
    const installed = 'npx --no-install tech-lead-stack';
    inProject(`${installed} init --yes --no-rtk --ide cursor`);
    const step = harnessSkill.match(
      /`(\.\/\.ai\/rtk-run run eval-harness run)`/
    )?.[1];
    const fallback = harnessSkill.match(
      /`npx -y tech-lead-stack@latest (tool eval-harness) …`/
    )?.[1];
    if (!step || !fallback) {
      throw new Error(
        'The served eval-harness skill lacks ./.ai/rtk-run or its npx form.'
      );
    }
    for (const command of [step, `${installed} ${fallback} run`]) {
      const reportFile = inProject(command).match(/^report: (.+)$/m)?.[1];
      const text = reportFile && fs.readFileSync(reportFile, 'utf8');
      if (!text?.includes('chat.go#Chat.Completions.New:1')) {
        throw new Error(`\`${command}\` did not report the Go call.`);
      }
      fs.rmSync(reportFile);
    }
    console.log(
      `Smoke test passed: ${path.basename(tarball)} starts, serves bundled skills, runs doctor, a shipped script and the commands of the eval-harness skill.`
    );
  } finally {
    child.removeAllListeners('exit');
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const tarball = process.argv[2];
if (!tarball || !fs.existsSync(tarball)) {
  console.error(
    'Usage: node scripts/smoke-npm-package.mjs <path/to/package.tgz>'
  );
  process.exit(2);
}
smoke(tarball).catch((err) => {
  console.error(`Smoke test failed: ${err.message}`);
  process.exit(1);
});
