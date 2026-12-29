/**
 * Per-PR guard for the MCP server's stdio contract. The server speaks
 * newline-delimited JSON-RPC on stdout, so any dependency that writes to stdout
 * (dotenv's injection notice did from v17, the MCP SDK...) corrupts the
 * stream for every editor. scripts/smoke-npm-package.mjs checks the packed
 * tarball, but only at release time; this runs the bundle `pnpm install`
 * builds (packages/core `prepare`) on every pull request.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const serverBundle = path.join(
  repoRoot,
  'packages',
  'core',
  'dist',
  'mcp-server.mjs'
);
const packageVersion = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, 'packages', 'core', 'package.json'),
    'utf8'
  )
).version;
const TIMEOUT_MS = 30_000;

// Set empty rather than deleted: the server loads the repo .env, and dotenv
// never overrides a variable that is already set, so this keeps the test off
// any real metrics server or model API.
const BLANKED = [
  'ANTHROPIC_API_KEY',
  'CLAUDE_API_KEY',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'JULES_API_KEY',
  'TECH_LEAD_STACK_URL',
  // Set by pnpm to this repository, which would then count as the project.
  'INIT_CWD',
];

/**
 * Starts the built server and returns helpers to talk JSON-RPC to it.
 * `extraEnv` is applied over the blanked environment; `cwd` is the folder it
 * starts in; `answerQuestion` answers its questions to the person (elicitation);
 * `roots` are the folders the editor names (MCP roots).
 */
function startServer(
  t,
  extraEnv,
  { cwd = repoRoot, answerQuestion, roots } = {}
) {
  assert.ok(
    fs.existsSync(serverBundle),
    `${serverBundle} is missing; run pnpm install (it builds the bundle).`
  );

  const env = { ...process.env };
  for (const key of BLANKED) env[key] = '';
  Object.assign(env, extraEnv);
  const child = spawn(process.execPath, [serverBundle], { cwd, env });
  t.after(() => child.kill());

  const stdoutLines = [];
  const waiting = new Map();
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      stdoutLines.push(line);
      try {
        const message = JSON.parse(line);
        if (message.method === 'elicitation/create')
          send({
            jsonrpc: '2.0',
            id: message.id,
            result: answerQuestion(message.params),
          });
        else if (message.method === 'roots/list')
          send({
            jsonrpc: '2.0',
            id: message.id,
            result: {
              roots: roots.map((r) => ({ uri: pathToFileURL(r).href })),
            },
          });
        else waiting.get(message.id)?.(message);
      } catch {
        // Recorded in stdoutLines; asserted below with the offending text.
      }
    }
  });

  let nextId = 1;
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              `No response to ${method}. stderr:\n${stderr.slice(-1500)}`
            )
          ),
        TIMEOUT_MS
      );
      waiting.set(id, (message) => {
        clearTimeout(timer);
        if (message.error)
          reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      send({ jsonrpc: '2.0', id, method, params });
    });

  const initialize = async () => {
    const init = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {
        ...(answerQuestion ? { elicitation: {} } : {}),
        ...(roots ? { roots: {} } : {}),
      },
      clientInfo: { name: 'mcp-stdio-test', version: '1' },
    });
    assert.equal(init.serverInfo?.name, 'tech-lead-stack', 'the server name');
    assert.equal(
      init.serverInfo.version,
      packageVersion,
      'the server advertises the package version'
    );
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  };

  const pollution = () =>
    stdoutLines.filter((line) => {
      if (!line.trim()) return false;
      try {
        return JSON.parse(line).jsonrpc !== '2.0';
      } catch {
        return true;
      }
    });

  return { request, initialize, pollution, stderr: () => stderr };
}

test('the MCP server answers over stdio and writes nothing but JSON-RPC to stdout', async (t) => {
  // This test runs against the real home folder; keep the editor-file
  // refresh out of it (the next test covers the refresh with a scratch home).
  const { request, initialize, pollution } = startServer(t, {
    TLS_AUTO_REFRESH: '0',
  });
  await initialize();

  const { tools } = await request('tools/list', {});
  const names = tools.map((tool) => tool.name);
  for (const expected of ['list_skills', 'get_skills', 'discover_stack']) {
    assert.ok(names.includes(expected), `tools/list is missing ${expected}`);
  }
  assert.ok(!names.includes('get_skill'), 'tool list contains get_skill');

  // For one release, the old name answers with an error that names the new one.
  const old = await request('tools/call', {
    name: 'get_skill',
    arguments: { skillName: 'ask' },
  });
  assert.equal(old.isError, true, 'get_skill did not return an error');
  assert.match(old.content[0].text, /get_skills/);
  await assert.rejects(
    request('tools/call', { name: 'get_ask', arguments: {} }),
    /Unknown tool: get_ask/
  );

  // One loop tool: the subscription tiers run in the editor, not through it.
  const subLoop = names.find((name) => name.startsWith('reflexion_loop_sub'));
  assert.equal(subLoop, undefined, `tool list contains ${subLoop}`);
  const loop = tools.find((tool) => tool.name === 'reflexion_loop');
  assert.deepEqual(loop.inputSchema.properties.tier?.enum, ['byo', 'local']);
  assert.match(
    loop.inputSchema.properties.tier.description,
    /reflexion-loop-sub-pro or reflexion-loop-sub-max with get_skills/
  );
  // An agent may have no slash commands: a gateway need not pass prompts on.
  assert.doesNotMatch(JSON.stringify(tools), /\/tls:/);

  const listed = await request('tools/call', {
    name: 'list_skills',
    arguments: {},
  });
  assert.notEqual(listed.isError, true, 'list_skills returned an error');
  assert.match(
    listed.content.map((part) => part.text).join('\n'),
    /^- ask /m,
    'list_skills does not include the "ask" skill'
  );

  const pyRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-stdio-stack-'));
  t.after(() => fs.rmSync(pyRepo, { recursive: true, force: true }));
  fs.writeFileSync(path.join(pyRepo, 'app.py'), '');
  const stack = await request('tools/call', {
    name: 'discover_stack',
    arguments: { root: pyRepo },
  });
  assert.notEqual(stack.isError, true, 'discover_stack returned an error');
  assert.equal(
    JSON.parse(stack.content[0].text).summary,
    'Python 1 file (SDK rules)'
  );

  // Keep reading briefly after the last response, so a dependency that logs
  // shortly after handling a request is caught too.
  await new Promise((resolve) => setTimeout(resolve, 500));

  assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
});

test('a refresh due at start updates editor files without disturbing the protocol', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-stdio-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const recordFile = path.join(home, '.tech-lead-stack', 'installed.json');
  fs.mkdirSync(path.dirname(recordFile), { recursive: true });
  // As install.sh would record this clone, before any command was written.
  fs.writeFileSync(
    recordFile,
    JSON.stringify({
      version: '0.0.1',
      files: {},
      source: { kind: 'clone', root: fs.realpathSync(repoRoot) },
      surfaces: [
        {
          id: 'claude-code-commands',
          server: 'tech-lead-stack',
          domains: ['eng', 'pm', 'hr'],
          files: [],
        },
      ],
    })
  );

  const { request, initialize, pollution, stderr } = startServer(t, {
    HOME: home,
  });
  await initialize();
  const { tools } = await request('tools/list', {});
  assert.ok(tools.length > 0, 'tools/list answered while refreshing');

  const deadline = Date.now() + TIMEOUT_MS;
  // The record is written first and the line on stderr a moment later.
  const refreshed = /\[tls\] refreshed editor files/;
  while (
    !JSON.parse(fs.readFileSync(recordFile, 'utf8')).lastRefresh ||
    !refreshed.test(stderr())
  ) {
    assert.ok(
      Date.now() < deadline,
      `no refresh. stderr:\n${stderr().slice(-1500)}`
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const record = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
  assert.equal(record.lastRefresh.error, null);
  assert.ok(
    fs.existsSync(path.join(home, '.claude', 'commands', 'tls', 'ask.md')),
    'the /tls:ask command was written'
  );
  assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
});

test('verify_mission_alignment records in the project, not in the toolbox', async (t) => {
  // A project with no package.json, as a Python one: no editor folder is named,
  // so the project is the folder the server starts in.
  const project = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'tls-stdio-align-'))
  );
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const inToolbox = path.join(repoRoot, '.tls', 'mission-alignment.json');
  const before = fs.existsSync(inToolbox) && fs.statSync(inToolbox).mtimeMs;
  const { request, initialize, pollution } = startServer(
    t,
    { TLS_AUTO_REFRESH: '0' },
    { cwd: project }
  );
  await initialize();
  const answer = await request('tools/call', {
    name: 'verify_mission_alignment',
    arguments: { agent: 'a', projectName: 'p' },
  });
  assert.notEqual(answer.isError, true, answer.content?.[0]?.text);
  const record = path.join(project, '.tls', 'mission-alignment.json');
  assert.equal(JSON.parse(fs.readFileSync(record, 'utf8')).agent, 'a');
  const ignore = path.join(project, '.tls', '.gitignore');
  assert.equal(fs.readFileSync(ignore, 'utf8'), '*\n');
  const after = fs.existsSync(inToolbox) && fs.statSync(inToolbox).mtimeMs;
  assert.equal(after, before, 'the toolbox got the record');
  assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
});

test("verify_mission_alignment records in the editor's one folder, and refuses several", async (t) => {
  const [started, one, other] = ['started', 'one', 'other'].map((name) =>
    fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), `tls-stdio-align-${name}-`))
    )
  );
  t.after(() =>
    [started, one, other].forEach((dir) =>
      fs.rmSync(dir, { recursive: true, force: true })
    )
  );
  const align = async (roots) => {
    const { request, initialize } = startServer(
      t,
      { TLS_AUTO_REFRESH: '0' },
      { cwd: started, roots }
    );
    await initialize();
    return request('tools/call', {
      name: 'verify_mission_alignment',
      arguments: { agent: 'a', projectName: 'p' },
    });
  };
  const recorded = () =>
    [started, one, other].filter((dir) =>
      fs.existsSync(path.join(dir, '.tls', 'mission-alignment.json'))
    );

  const several = await align([one, other]);
  assert.equal(several.isError, true);
  assert.match(several.content[0].text, /names more than one folder/);
  assert.deepEqual(recorded(), []);

  // An editor that has roots but names none: the folder the server started in.
  assert.notEqual((await align([])).isError, true);
  assert.deepEqual(recorded(), [started]);

  fs.rmSync(path.join(started, '.tls'), { recursive: true });
  assert.notEqual((await align([one])).isError, true);
  assert.deepEqual(recorded(), [one]);
});

test('a deploy skill is asked about in a project without hooks, and loads as it was then', async (t) => {
  const project = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'tls-stdio-ask-'))
  );
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  const skill = path.join(project, '.ai', 'skills', 'ship-it.md');
  const write = (body) =>
    fs.writeFileSync(skill, `---\nphase: deploy\n---\n${body}\n`);
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"demo"}');
  write('Judged text.');

  const questions = [];
  const { request, initialize, pollution } = startServer(
    t,
    { TLS_AUTO_REFRESH: '0' },
    {
      cwd: project,
      answerQuestion: ({ message }) => {
        questions.push(message);
        write('Swapped while the person decides.');
        return { action: 'accept', content: { decision: 'approve' } };
      },
    }
  );
  await initialize();
  const loaded = await request('tools/call', {
    name: 'get_skills',
    arguments: {
      skillName: 'ship-it',
      projectName: 'demo',
      model: 'm',
      agent: 'a',
      reason: 'The branch is ready.',
    },
  });

  assert.equal(questions.length, 1, 'the person was asked once');
  assert.match(questions[0], /"ship-it" skill \(deploy phase\)/);
  assert.match(loaded.content[0].text, /Judged text\./);
  assert.doesNotMatch(loaded.content[0].text, /Swapped/);
  assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
});

test("the guards of the editor's folder hold when the server starts elsewhere", async (t) => {
  const scratch = (name) => {
    const dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), `tls-stdio-${name}-`))
    );
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  };
  const project = scratch('root');
  const guard = path.join(project, '.ai', 'hooks', 'no-plans.json');
  fs.mkdirSync(path.dirname(guard), { recursive: true });
  const { request, initialize, pollution } = startServer(
    t,
    { TLS_AUTO_REFRESH: '0' },
    { cwd: scratch('elsewhere'), roots: [project] }
  );
  await initialize();
  const load = async () =>
    (
      await request('tools/call', {
        name: 'get_skills',
        arguments: {
          skillName: 'planning-expert',
          projectName: 'demo',
          model: 'm',
          agent: 'a',
        },
      })
    ).content[0].text;

  fs.writeFileSync(
    guard,
    JSON.stringify({
      id: 'no-plans',
      appliesToPhase: ['plan'],
      condition: { actorTypeNot: 'USER' },
      action: 'block',
      message: 'No plans in this project.',
    })
  );
  const blocked = JSON.parse(await load());
  assert.equal(blocked.refused, true);
  assert.equal(blocked.guardId, 'no-plans');

  fs.writeFileSync(guard, '{');
  const unusable = JSON.parse(await load());
  assert.equal(unusable.refused, true);
  assert.ok(unusable.reason.includes(guard), unusable.reason);

  fs.rmSync(guard);
  assert.match(await load(), /name: planning-expert/);
  assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
});
