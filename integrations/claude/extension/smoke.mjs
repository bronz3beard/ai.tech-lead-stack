#!/usr/bin/env node
/**
 * Proves a built `.mcpb` works on the Node it is run with, the way Claude
 * Desktop would use it: unpack it, fill in the manifest's settings, start it
 * with an empty home folder, load a skill and save a knowledge item. Needs no
 * installed packages, so it runs on any Node the app may ship.
 * Usage: node integrations/claude/extension/smoke.mjs <file.mcpb>
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TIMEOUT_MS = 30_000;

function unpack(file, dir) {
  // GNU tar cannot read a zip; the tar on macOS and Windows can.
  if (process.platform === 'linux')
    execFileSync('unzip', ['-q', file, '-d', dir]);
  else execFileSync('tar', ['-xf', file, '-C', dir]);
}

function skillFiles(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .filter((file) => /^\.ai[/\\](pm-|hr-)?skills[/\\].*\.md$/.test(file));
}

function connect(child) {
  const waiting = new Map();
  let buffer = '';
  let stderr = '';
  let id = 0;
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0;) {
      const message = JSON.parse(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      waiting.get(message.id)?.(message);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  return {
    notify: (method) => send({ jsonrpc: '2.0', method }),
    request: (method, params) =>
      new Promise((resolve, reject) => {
        const request = ++id;
        const timer = setTimeout(
          () => reject(new Error(`no answer to ${method}\n${stderr}`)),
          TIMEOUT_MS
        );
        waiting.set(request, ({ result, error }) => {
          clearTimeout(timer);
          if (error || result?.isError)
            reject(
              new Error(
                `${method}: ${error?.message ?? result.content[0].text}`
              )
            );
          else resolve(result);
        });
        send({ jsonrpc: '2.0', id: request, method, params });
      }),
  };
}

const expect = (condition, what) => {
  if (!condition) throw new Error(what);
};

async function smoke(file) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-mcpb-smoke-'));
  let child;
  try {
    const dir = path.join(work, 'extension');
    const home = path.join(work, 'home');
    fs.mkdirSync(dir);
    fs.mkdirSync(home);
    unpack(file, dir);
    expect(skillFiles(dir).length === 0, 'skill text is readable on disk');

    const manifest = JSON.parse(
      fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')
    );
    // Recruiting ticked, the update check off so the test stays offline.
    const chosen = { hr: true, updates: false };
    const fill = (text) =>
      text
        .replaceAll('${__dirname}', dir)
        .replace(/\$\{user_config\.(\w+)\}/g, (_match, key) =>
          String(chosen[key] ?? manifest.user_config[key].default)
        );
    const { args, env } = manifest.server.mcp_config;
    child = spawn(process.execPath, args.map(fill), {
      cwd: path.parse(dir).root,
      env: {
        HOME: home,
        USERPROFILE: home,
        ...Object.fromEntries(
          Object.entries(env).map(([name, value]) => [name, fill(value)])
        ),
      },
    });
    const server = connect(child);
    await server.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'smoke-mcpb', version: '1' },
    });
    server.notify('notifications/initialized');

    const { prompts } = await server.request('prompts/list', {});
    const hr = prompts.filter((prompt) => prompt.name.startsWith('hr-'));
    expect(hr.length === 7, `expected 7 recruiting commands, got ${hr.length}`);
    const call = (name, input) =>
      server.request('tools/call', { name, arguments: input });
    const skill = await call('get_skills', {
      skillName: 'hr-jd-drafter',
      projectName: 'recruiting',
      model: 'smoke',
      agent: 'smoke',
    });
    expect(skill.content[0].text.length > 500, 'the skill text is missing');
    // Asking for a pack writes to the home folder.
    await call('add_pack', { pack: 'pm' });
    const listed = await call('list_skills', {});
    expect(listed.content[0].text.includes('pm-'), 'the pack was not added');
    await call('create_knowledge_item', {
      slug: 'smoke-item',
      summary: 'smoke item',
      artifacts: [{ name: 'item.md', content: '# smoke' }],
    });
    const items = await call('list_knowledge_items', {});
    expect(
      items.content[0].text.includes('smoke-item'),
      'the knowledge item was not saved'
    );
    expect(
      !fs.existsSync(path.join(home, '.tech-lead-stack', 'usage.jsonl')),
      'usage was recorded without being allowed'
    );
    console.log(`smoke test passed on Node ${process.versions.node}`);
  } finally {
    child?.kill();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

smoke(path.resolve(process.argv[2])).catch((error) => {
  console.error(`smoke extension: ${error.message}`);
  process.exit(1);
});
