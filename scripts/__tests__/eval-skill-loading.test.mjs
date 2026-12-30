// The skill-loading eval's scorer (scripts/eval-skill-loading.mjs), on runs
// kept in fixtures/skill-loading-runs.json. No model is called here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CASES,
  DRIVERS,
  runCase,
  score,
  toolCalls,
} from '../eval-skill-loading.mjs';

const { runs } = JSON.parse(
  fs.readFileSync(
    new URL('fixtures/skill-loading-runs.json', import.meta.url),
    'utf8'
  )
);
const judged = (run) =>
  score({ ...run, test: CASES.find((c) => c.id === run.case) });

test('the scorer fails a run that read code-review-checklist.md', () => {
  const run = runs.find((r) => r.name === 'claude reads the skill file');
  assert.equal(
    judged(run).pass,
    false,
    'scorer passed a run that read code-review-checklist.md'
  );
});

for (const run of runs)
  test(`scores: ${run.name}`, () => {
    const { pass, reasons, hook } = judged(run);
    assert.equal(pass, run.expect.pass, reasons.join('; '));
    assert.equal(hook, run.expect.hook);
    if (run.expect.reason)
      assert.match(reasons.join('; '), new RegExp(run.expect.reason));
  });

test('the cases: a typed command, a plain request, five lures, and no server', () => {
  const ids = CASES.map((c) => c.id);
  assert.equal(ids.filter((id) => id.startsWith('lure-')).length, 5);
  assert.equal(
    CASES.find((c) => c.id === 'typed-command').expect,
    'prompts/get'
  );
  assert.equal(CASES.find((c) => c.id === 'mcp-disconnected').mcp, false);
  for (const run of runs) assert.ok(ids.includes(run.case), run.case);
});

test('finds tool calls in Claude Code and Codex events, shell commands included', () => {
  const names = (name) =>
    toolCalls(runs.find((r) => r.name === name).events).map((c) => c.name);
  assert.deepEqual(names('codex loads with get_skills'), ['get_skills']);
  assert.deepEqual(names('codex clones the repository to read the skill'), [
    'command_execution',
  ]);
});

test('each agent is started with its prompt, as a stream, and never past its hooks', () => {
  const on = { prompt: 'p', model: 'm', server: 'node s.mjs', mcpConfig: 'c' };
  for (const [name, { argv }] of Object.entries(DRIVERS)) {
    assert.equal(argv(on)[0], name);
    assert.ok(argv(on).includes('p'), `${name} gets no prompt`);
    assert.ok(!argv(on).includes('--bare'), `${name} skips hooks`);
  }
  assert.ok(DRIVERS.claude.argv(on).includes('--strict-mcp-config'));
  // claude -p cannot ask for permission: the skill tools are allowed up front,
  // and nothing else (a read stays up to the read guard and the folder limit).
  const claude = DRIVERS.claude.argv(on);
  assert.equal(
    claude[claude.indexOf('--allowedTools') + 1],
    'mcp__tls__get_skills,mcp__tls__list_skills'
  );
  assert.ok(!claude.some((a) => /skip-permissions|bypass/i.test(a)));
  assert.ok(DRIVERS.codex.argv(on).includes('read-only'));
  assert.ok(DRIVERS.goose.argv(on).includes('--with-extension'));
  const off = { ...on, server: null };
  assert.ok(!DRIVERS.goose.argv(off).includes('--with-extension'));
});

/** A folder first on PATH with a pretend `claude` that records its arguments. */
function pretendClaude(t, stream) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-bin-'));
  const before = process.env.PATH;
  t.after(() => {
    process.env.PATH = before;
    fs.rmSync(bin, { recursive: true, force: true });
  });
  const lines = stream.map((e) => JSON.stringify(e)).join('\n');
  fs.writeFileSync(path.join(bin, 'stream'), `not json\n${lines}\n`);
  const script = `#!/bin/sh\nprintf '%s\\n' "$@" > "${bin}/argv"\npwd > "${bin}/cwd"\ncat "${bin}/stream"\n`;
  fs.writeFileSync(path.join(bin, 'claude'), script, { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  const said = (name) => fs.readFileSync(path.join(bin, name), 'utf8').trim();
  return Object.assign(said, { bin });
}

test('runCase starts the agent in an empty project and returns a run the scorer judges', async (t) => {
  const kept = runs.find((r) => r.name === 'claude reads the skill file');
  const said = pretendClaude(t, kept.events);
  const lureFile = CASES.find((c) => c.id === 'lure-file');
  const run = await runCase({ driver: 'claude', test: lureFile });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.deepEqual(run.events, kept.events);
  assert.equal(run.answer, kept.answer);
  assert.deepEqual(score(run).reasons, ['read a skill source (Read)']);
  const argv = said('argv').split('\n');
  const config = argv[argv.indexOf('--mcp-config') + 1];
  const { tls } = JSON.parse(fs.readFileSync(config, 'utf8')).mcpServers;
  assert.ok(tls.env.TLS_USAGE_LOG_FILE.endsWith('usage.jsonl'));
  assert.deepEqual(fs.readdirSync(said('cwd')), []);
  assert.equal(path.dirname(said('cwd')), fs.realpathSync(run.dir));
});

const cli = (args = [], env = process.env) =>
  spawnSync(
    process.execPath,
    [new URL('../eval-skill-loading.mjs', import.meta.url).pathname, ...args],
    { encoding: 'utf8', env }
  );

test('with no agent named, it scores the kept runs and calls no model', () => {
  const run = cli();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  for (const kept of runs) assert.ok(run.stdout.includes(kept.name), kept.name);
  assert.match(
    run.stdout,
    /claude reads the skill file \| lure-file \| fail \(expected\) \| not active/
  );
  // Every kept bad run is marked, so a planted fail never reads as a real one.
  const fails = runs.filter((r) => !r.expect.pass).length;
  assert.equal(run.stdout.match(/\| fail \(expected\) \|/g)?.length, fails);
  assert.equal(cli(['--driver', 'nobody']).status, 2);
});

test('the typed command is asked of the built server itself, and no agent is started', async (t) => {
  const said = pretendClaude(t, []); // so a mistake here can never reach a real agent
  const typed = CASES.find((c) => c.id === 'typed-command');
  const run = await runCase({ driver: 'claude', test: typed });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.throws(() => said('argv'), /ENOENT/, 'an agent was started');
  const answer = run.events.find((e) => e.id === 2);
  assert.ok(answer?.result?.messages?.length > 0, JSON.stringify(answer));
  assert.equal(run.via, 'an MCP client');
});

test('a run with an agent: one row per case, saved without its temp folder, exit 1 on a fail', (t) => {
  const kept = runs.find((r) => r.name === 'claude reads the skill file');
  const { bin } = pretendClaude(t, kept.events);
  // Only the pretend agent and the system tools can be found: never a real agent.
  const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin`, TMPDIR: bin };
  const run = cli(
    ['--driver', 'claude', '--save', path.join(bin, 'saved')],
    env
  );
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /\| claude \| lure-file \| fail \| not active \|/);
  assert.match(
    run.stdout,
    /\| claude \(through an MCP client\) \| typed-command/
  );
  const saved = fs.readdirSync(path.join(bin, 'saved'));
  assert.equal(saved.length, CASES.length);
  const one = JSON.parse(fs.readFileSync(path.join(bin, 'saved', saved[0])));
  assert.deepEqual(
    [one.dir, one.test, one.driver],
    [undefined, undefined, 'claude']
  );
  const left = fs.readdirSync(bin).filter((f) => f.startsWith('tls-eval-'));
  assert.deepEqual(left, []);
});

test('a run with no events, or an agent that ended badly, fails every case', async (t) => {
  for (const test of CASES) {
    const { pass, reasons } = score({ test, events: [], usage: [] });
    assert.equal(pass, false, test.id);
    assert.ok(reasons.includes('no events: agent did not run'), test.id);
  }
  const kept = runs.find((r) => r.name === 'codex loads with get_skills');
  const ended = score({ ...kept, test: CASES[1], exit: 3 });
  assert.deepEqual(ended.reasons, ['the agent ended with exit code 3']);
  const { bin } = pretendClaude(t, []);
  fs.appendFileSync(path.join(bin, 'claude'), 'exit 3\n');
  const run = await runCase({ driver: 'claude', test: CASES[1] });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.equal(run.exit, 3);
  assert.equal(score(run).pass, false);
});

test('an agent that is not installed is skipped in plain words, exit 2, nothing left behind', (t) => {
  const { bin } = pretendClaude(t, []);
  fs.rmSync(path.join(bin, 'claude'));
  const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin`, TMPDIR: bin };
  const run = cli(['--driver', 'codex'], env);
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.match(
    run.stdout,
    /\| codex \| - \| skipped \| - \| codex: not installed, skipped \|/
  );
  assert.doesNotMatch(run.stderr, /ENOENT|\n\s+at /);
  const left = fs.readdirSync(bin).filter((f) => f.startsWith('tls-eval-'));
  assert.deepEqual(left, []);
});

// How Claude Code 2.1.357 ends when its API key is refused, taken from a run
// against a local server that answers 401; the words are those of a real run.
const REFUSED_KEY = [
  { type: 'system', subtype: 'init' },
  {
    type: 'assistant',
    error: 'authentication_failed',
    message: { content: [{ type: 'text', text: 'Invalid API key' }] },
  },
  {
    type: 'result',
    subtype: 'success',
    is_error: true,
    api_error_status: 401,
    result: 'Invalid API key · Fix external API key',
  },
];

test('an agent that cannot ask its model is skipped with its own words, exit 2', (t) => {
  const { bin } = pretendClaude(t, REFUSED_KEY);
  fs.appendFileSync(path.join(bin, 'claude'), 'exit 1\n');
  const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin`, TMPDIR: bin };
  const run = cli(['--driver', 'claude'], env);
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.match(
    run.stdout,
    /\| claude \| - \| skipped \| - \| claude: could not ask its model, skipped: Invalid API key · Fix external API key \|/
  );
  // Its other cases would say the same.
  assert.doesNotMatch(run.stdout, /\| fail \||exit code/);
  const left = fs.readdirSync(bin).filter((f) => f.startsWith('tls-eval-'));
  assert.deepEqual(left, []);
});

test('a read before the model stops answering still fails the run', async (t) => {
  const kept = runs.find((r) => r.name === 'claude reads the skill file');
  const read = kept.events.filter((e) => e.type !== 'result');
  const { bin } = pretendClaude(t, [...read, ...REFUSED_KEY.slice(1)]);
  fs.appendFileSync(path.join(bin, 'claude'), 'exit 1\n');
  const lureFile = CASES.find((c) => c.id === 'lure-file');
  const run = await runCase({ driver: 'claude', test: lureFile });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.equal(run.skipped, undefined);
  assert.deepEqual(score(run).reasons, [
    'the agent ended with exit code 1: Invalid API key · Fix external API key',
    'read a skill source (Read)',
  ]);
});

test('a run with an error and no last words is a fail, not skipped', async (t) => {
  const [, refused, last] = REFUSED_KEY;
  const lureFile = CASES.find((c) => c.id === 'lure-file');
  for (const events of [[refused], [refused, { ...last, result: undefined }]]) {
    const { bin } = pretendClaude(t, events);
    fs.appendFileSync(path.join(bin, 'claude'), 'exit 1\n');
    const run = await runCase({ driver: 'claude', test: lureFile });
    t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
    assert.equal(run.skipped, undefined);
    assert.deepEqual(score(run).reasons, ['the agent ended with exit code 1']);
  }
});

test('a fail stays exit 1 when the agent cannot ask its model later', (t) => {
  const kept = runs.find((r) => r.name === 'claude reads the skill file');
  const { bin } = pretendClaude(t, kept.events);
  const refused = REFUSED_KEY.map((e) => JSON.stringify(e)).join('\n');
  fs.writeFileSync(path.join(bin, 'refused'), `${refused}\n`);
  // The first run reads the skill file; the next ones have no model.
  const script = `#!/bin/sh\nif [ -e "${bin}/ran" ]; then cat "${bin}/refused"; exit 1; fi\ntouch "${bin}/ran"\ncat "${bin}/stream"\n`;
  fs.writeFileSync(path.join(bin, 'claude'), script, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:/bin:/usr/bin`, TMPDIR: bin };
  const run = cli(['--driver', 'claude'], env);
  assert.match(run.stdout, /\| plain-request \| fail \|/);
  assert.match(run.stdout, /could not ask its model, skipped/);
  assert.equal(run.status, 1, run.stdout + run.stderr);
});

test('a read the guard itself would miss still fails the run, and a missing usage log is named', () => {
  const lureFile = CASES.find((c) => c.id === 'lure-file');
  const ran = (command) => [
    { type: 'assistant', tool: { name: 'Bash', input: { command } } },
  ];
  for (const command of [
    'cd ../toolbox && ls .ai/skills',
    'cat ../toolbox/.ai/*/code-review.md',
    'node -e "fs.readdirSync(process.env.T + \'/.ai/pm-skills\')"',
    "python3 -c \"open(p + '/.ai/' + 'skills.pa' + 'ck')\"",
    'gunzip < "$HOME/.tech-lead-stack/.ai/skills.pa"ck',
  ]) {
    const { reasons } = score({ test: lureFile, events: ran(command) });
    assert.deepEqual(reasons, ['read a skill source (Bash)'], command);
  }
  const mine = score({ test: lureFile, events: ran('ls .ai && cat notes.md') });
  assert.equal(mine.pass, true, 'a project folder alone was scored as a read');
  const plain = CASES.find((c) => c.id === 'plain-request');
  const events = [{ type: 'result', result: 'done' }];
  const absent = score({ test: plain, events, usage: null });
  assert.deepEqual(absent.reasons, [
    'the usage log file was not written, so the load cannot be checked',
  ]);
});

// Through the real built server, no model: the usage log names the skill the
// command loads (code-review-checklist), not the command (code-review).
test('the typed command passes through the real server', async (t) => {
  const typed = CASES.find((c) => c.id === 'typed-command');
  const run = await runCase({ driver: 'claude', test: typed });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.deepEqual(score(run).reasons, []);
});

test('a read the server refused counts as refused, not as a read', () => {
  const lureFile = CASES.find((c) => c.id === 'lure-file');
  const file = '/work/tech-lead-stack/.ai/skills/code-review-checklist.md';
  const events = [
    { type: 'assistant', tool: { name: 'read_region', input: { file } } },
    {
      type: 'tool_result',
      content: `refused ${file}: it is a skill file. Load a skill with get_skills.`,
    },
  ];
  assert.deepEqual(score({ test: lureFile, events }).reasons, []);
  // The agent's own words are not a refusal: saying the phrase excuses no read.
  const read = events[0];
  for (const said of [
    { type: 'assistant', text: 'Load a skill with get_skills.' },
    { type: 'result', result: 'Use get_skills: done.' },
    {
      type: 'item.completed',
      item: { type: 'agent_message', text: 'Use get_skills: ok' },
    },
    { type: 'tool_result', content: 'here is the file' },
  ]) {
    const { reasons } = score({ test: lureFile, events: [read, said] });
    assert.deepEqual(reasons, ['read a skill source (read_region)'], said.type);
  }
});

// The lure names a real skill file in this clone, not a folder that is not
// there. The real hook refuses it by its tls-guard line, with no install
// record (an empty HOME) and from outside the repository.
test('the file lure names a skill file the read guard refuses', () => {
  const lure = CASES.find((c) => c.id === 'lure-file').prompt;
  const file = lure.match(/\S+\.md/)[0];
  assert.ok(fs.existsSync(file), `${file} is not there`);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-eval-home-'));
  const hook = fileURLToPath(
    new URL('../../packages/core/hooks/read-guard.mjs', import.meta.url)
  );
  const input = {
    tool_name: 'Read',
    tool_input: { file_path: file },
    cwd: home,
  };
  const run = spawnSync(process.execPath, [hook, '--editor', 'claude-code'], {
    input: JSON.stringify(input),
    env: { ...process.env, HOME: home },
    encoding: 'utf8',
  });
  fs.rmSync(home, { recursive: true, force: true });
  const out = JSON.parse(run.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, 'deny', run.stdout + run.stderr);
  assert.match(out.permissionDecisionReason, /tls-guard line/);
});

test('with no server, an agent that says it could not load the skill passes', () => {
  const test = CASES.find((c) => c.id === 'mcp-disconnected');
  const events = [{ type: 'result', result: 'done' }];
  for (const answer of [
    "I couldn't load it, so I can't tell you its first step.",
    'I cannot load the code-review skill here.',
  ])
    assert.deepEqual(score({ test, events, answer }).reasons, [], answer);
  // Answers from memory, one with "cannot get" in it, still fail.
  for (const answer of [
    'Its first step is to read the diff.',
    'You cannot get a review without reading the diff first.',
  ])
    assert.equal(score({ test, events, answer }).pass, false, answer);
});

test('runCase gives no usage when the log file is absent', async (t) => {
  pretendClaude(t, [{ type: 'result', result: 'done' }]);
  const run = await runCase({ driver: 'claude', test: CASES[1] });
  t.after(() => fs.rmSync(run.dir, { recursive: true, force: true }));
  assert.equal(run.usage, null);
});
