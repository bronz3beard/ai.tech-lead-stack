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
import http from 'node:http';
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
// For tests that wait for something other than an answer.
const LIMIT = { timeout: TIMEOUT_MS };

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
 * starts in; `answerQuestion` answers its questions to the person (elicitation),
 * or returns nothing to leave them open; `onNotification` gets what the server
 * sends without asking for an answer; `roots` are the folders the editor names (MCP roots).
 */
function startServer(
  t,
  extraEnv,
  { cwd = repoRoot, answerQuestion, onNotification, roots } = {}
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
  child.once('exit', () => {
    const error = { message: `the server exited. stderr:\n${stderr}` };
    for (const answer of waiting.values()) answer({ error });
  });
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      stdoutLines.push(line);
      try {
        const message = JSON.parse(line);
        if (message.method === 'elicitation/create') {
          const result = answerQuestion(message.params, message.id);
          if (result) send({ jsonrpc: '2.0', id: message.id, result });
        } else if (message.method?.startsWith('notifications/'))
          onNotification?.(message);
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

  /** Cancels the last request, as an editor does. Its answer never comes. */
  const cancelLast = () => {
    const requestId = nextId - 1;
    waiting.get(requestId)?.({ result: 'cancelled' });
    const params = { requestId };
    send({ jsonrpc: '2.0', method: 'notifications/cancelled', params });
  };

  /**
   * Stops the server as a gateway does, by closing its input or with SIGTERM.
   * Resolves with its exit code; fails when it is still there after 2 s.
   */
  const stop = (how) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('the server still runs after 2 s')),
        2000
      );
      child.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      if (how === 'SIGTERM') child.kill('SIGTERM');
      else child.stdin.end();
    });

  return {
    request,
    initialize,
    pollution,
    stderr: () => stderr,
    cancelLast,
    stop,
  };
}

function scratchFolder(t) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'tls-stdio-stop-'))
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A local model that takes a request and never answers it. */
async function silentModel(t) {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    env: {
      TLS_AUTO_REFRESH: '0',
      LOCAL_MODEL_NAME: 'silent',
      LOCAL_MODEL_ENDPOINT: `${url}/v1`,
    },
    /** The next request to it; `gone` resolves when the caller drops it. */
    nextRequest: () =>
      new Promise((resolve) =>
        server.once('request', (_, response) => {
          const gone = new Promise((r) => response.once('close', r));
          resolve({ gone });
        })
      ),
  };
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

for (const how of ['closed input', 'SIGTERM']) {
  test(`an idle server exits within 2 s: ${how}`, async (t) => {
    const { initialize, stop } = startServer(
      t,
      { TLS_AUTO_REFRESH: '0' },
      { cwd: scratchFolder(t) }
    );
    await initialize();
    assert.equal(await stop(how), 0);
  });

  test(
    `a server with a run at work exits within 2 s, and the run can go on: ${how}`,
    LIMIT,
    async (t) => {
      const cwd = scratchFolder(t);
      const model = await silentModel(t);
      const first = startServer(t, model.env, { cwd });
      await first.initialize();
      const asked = model.nextRequest();
      const started = await first.request('tools/call', {
        name: 'reflexion_loop',
        arguments: { brief: 'Add a health check.', tier: 'local' },
      });
      const runId = /Run ID: (\S+)/.exec(started.content[0].text)[1];
      await asked;
      assert.equal(await first.stop(how), 0);

      const file = path.join(cwd, '.reflexion-out', 'state.json');
      const assertResumable = () => {
        const state = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.equal(state.runId, runId);
        assert.equal(state.stopReason, undefined, 'saved as ended');
      };
      assertResumable();

      // A new server goes on from the saved step, tells its progress, and drops
      // the model call when the editor cancels.
      const progress = [];
      const second = startServer(t, model.env, {
        cwd,
        onNotification: ({ params }) => progress.push(params),
      });
      await second.initialize();
      const askedAgain = model.nextRequest();
      const resumed = second.request('tools/call', {
        name: 'reflexion_resume',
        arguments: { runId, answers: { decisions: [] } },
        _meta: { progressToken: 'p1' },
      });
      const { gone } = await askedAgain;
      assert.ok(progress.length > 0, 'no progress was sent');
      progress.forEach((params, i) => {
        assert.equal(params.progressToken, 'p1');
        assert.equal(params.progress, i + 1);
      });
      second.cancelLast();
      await resumed;
      await gone;
      assertResumable();
      assert.equal(await second.stop(how), 0);
      assert.deepEqual(second.pollution(), []);
    }
  );
}

test(
  'a cancelled call withdraws its question to the person',
  LIMIT,
  async (t) => {
    let asked;
    const question = new Promise((resolve) => (asked = resolve));
    let withdrawn;
    const cancelled = new Promise((resolve) => (withdrawn = resolve));
    const { request, initialize, cancelLast, stop } = startServer(
      t,
      { TLS_AUTO_REFRESH: '0' },
      {
        cwd: scratchFolder(t),
        answerQuestion: (_, id) => void asked(id),
        onNotification: withdrawn,
      }
    );
    await initialize();
    const call = request('tools/call', {
      name: 'get_skills',
      arguments: {
        skillName: 'pr-automator',
        projectName: 'demo',
        model: 'm',
        agent: 'a',
        reason: 'The branch is ready.',
      },
    });
    const id = await question;
    cancelLast();
    await call;
    const { method, params } = await cancelled;
    assert.equal(method, 'notifications/cancelled');
    assert.equal(params.requestId, id);
    assert.equal(await stop('closed input'), 0);
  }
);

test(
  'a cancelled approval of a knowledge item changes nothing; Approve approves',
  LIMIT,
  async (t) => {
    let asked;
    const question = new Promise((resolve) => (asked = resolve));
    let withdrawn;
    const cancelled = new Promise((resolve) => (withdrawn = resolve));
    let answer;
    const home = scratchFolder(t);
    const store = path.join(home, 'store');
    const { request, initialize, cancelLast, pollution } = startServer(
      t,
      {
        TLS_AUTO_REFRESH: '0',
        HOME: home,
        USERPROFILE: home,
        KI_HOME: store,
      },
      {
        cwd: scratchFolder(t),
        answerQuestion: (_, id) => (asked(id), answer),
        onNotification: withdrawn,
      }
    );
    await initialize();
    const call = (name, args) =>
      request('tools/call', { name, arguments: { slug: 'plan', ...args } });
    await call('create_knowledge_item', {
      summary: 'The plan',
      artifacts: [{ name: 'plan.md', content: 'Step 1' }],
    });
    const file = path.join(store, 'plan', 'metadata.json');
    const before = fs.readFileSync(file, 'utf8');

    const approval = { status: 'human-approved' };
    const first = call('approve_knowledge_item', approval);
    const id = await Promise.race([question, first]);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'approved unasked');
    cancelLast();
    await first;
    assert.equal((await cancelled).params.requestId, id);
    assert.equal(fs.readFileSync(file, 'utf8'), before);

    answer = { action: 'accept', content: { decision: 'approve' } };
    const done = await call('approve_knowledge_item', approval);
    assert.notEqual(done.isError, true, done.content[0].text);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.approval.status, 'human-approved');
    assert.deepEqual(pollution(), [], 'non-JSON-RPC output reached stdout');
  }
);

test('a usage event is on disk when the server stops during the call', async (t) => {
  const home = scratchFolder(t);
  const metrics = await silentModel(t); // takes the event and never answers
  const { request, initialize, stop } = startServer(
    t,
    {
      TLS_AUTO_REFRESH: '0',
      HOME: home,
      USERPROFILE: home,
      TECH_LEAD_STACK_URL: metrics.url,
      TECH_LEAD_API_KEY: 'test',
    },
    { cwd: scratchFolder(t) }
  );
  await initialize();
  void request('tools/call', {
    name: 'get_skills',
    arguments: {
      skillName: 'planning-expert',
      projectName: 'demo',
      model: 'm',
      agent: 'a',
    },
  }).catch(() => undefined);
  assert.equal(await stop('closed input'), 0);

  const events = path.join(home, '.tech-lead-stack', 'events');
  const saved = fs
    .readdirSync(events, { recursive: true })
    .filter((name) => name.endsWith('.json'));
  assert.equal(saved.length, 1);
  assert.match(
    fs.readFileSync(path.join(events, saved[0]), 'utf8'),
    /planning-expert/
  );
});

// A person who is not a developer adds a pack by asking for it.
test(
  'add_pack records the pack and shows its commands at once',
  LIMIT,
  async (t) => {
    const home = scratchFolder(t);
    const notices = [];
    const server = startServer(
      t,
      { HOME: home, TLS_PACKS: '' },
      { onNotification: (message) => notices.push(message.method) }
    );
    await server.initialize();
    const record = path.join(home, '.tech-lead-stack', 'installed.json');
    const hrCommands = async () =>
      (await server.request('prompts/list', {})).prompts.filter((p) =>
        p.name.startsWith('hr-')
      ).length;
    const add = async (pack) =>
      (
        await server.request('tools/call', {
          name: 'add_pack',
          arguments: { pack },
        })
      ).content[0].text;
    assert.equal(await hrCommands(), 0);

    assert.match(await add('hr'), /Recruiting/);
    assert.equal(await hrCommands(), 7);
    assert.ok(notices.includes('notifications/prompts/list_changed'));
    const saved = JSON.parse(fs.readFileSync(record, 'utf8'));
    assert.deepEqual(saved.packs, ['developer', 'hr']);
    // init treats a record with a version as already set up.
    assert.equal(saved.version, null);
    assert.equal(saved.surfaces, null);

    assert.match(await add('hr'), /already/);
    await Promise.all([add('pm'), add('design')]);
    assert.deepEqual(JSON.parse(fs.readFileSync(record, 'utf8')).packs.sort(), [
      'design',
      'developer',
      'hr',
      'pm',
    ]);
    assert.deepEqual(fs.readdirSync(home), ['.tech-lead-stack']);
  }
);

test('add_pack never overwrites a damaged install record', LIMIT, async (t) => {
  const home = scratchFolder(t);
  const record = path.join(home, '.tech-lead-stack', 'installed.json');
  fs.mkdirSync(path.dirname(record), { recursive: true });
  fs.writeFileSync(record, '{ not json');
  const server = startServer(t, { HOME: home, TLS_PACKS: '' });
  await server.initialize();
  const answer = await server.request('tools/call', {
    name: 'add_pack',
    arguments: { pack: 'hr' },
  });
  assert.equal(answer.isError, true);
  assert.equal(fs.readFileSync(record, 'utf8'), '{ not json');
});

test(
  'the server tells the app what it is for and how to add a pack',
  LIMIT,
  async (t) => {
    const server = startServer(t, { HOME: scratchFolder(t) });
    const init = await server.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'mcp-stdio-test', version: '1' },
    });
    assert.match(init.instructions ?? '', /list_skills[\s\S]*add_pack/);
    assert.equal(init.capabilities.prompts.listChanged, true);
  }
);

test('the first list of skills names a newer download', LIMIT, async (t) => {
  const release = {
    name: 'Claude Desktop download v999.0.0',
    assets: [
      {
        name: 'tech-lead-stack.mcpb',
        browser_download_url: 'https://example.com/tech-lead-stack.mcpb',
      },
    ],
  };
  const web = http.createServer((_request, response) =>
    response.end(JSON.stringify(release))
  );
  await new Promise((done) => web.listen(0, '127.0.0.1', done));
  t.after(() => web.close());
  const server = startServer(t, {
    HOME: scratchFolder(t),
    TLS_UPDATE_URL: `http://127.0.0.1:${web.address().port}/`,
  });
  await server.initialize();
  const list = async () => {
    const answer = await server.request('tools/call', {
      name: 'list_skills',
      arguments: {},
    });
    return answer.content.map((part) => part.text).join('\n');
  };
  assert.match(await list(), /newer version \(999\.0\.0\)/);
  assert.doesNotMatch(await list(), /newer version/);
});
