// The reflexion command reads the settings files of the MCP server, in the
// same order (packages/core/src/lib/settings-files.ts).
import { after, it } from 'node:test';
import assert from 'node:assert';
import { execFile, spawnSync } from 'node:child_process';
import http from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'packages', 'core');
const TMP = await mkdtemp(path.join(os.tmpdir(), 'reflexion-settings-'));
after(() => rm(TMP, { recursive: true, force: true }));

const KEY = 'fake-key-value-0001';
const keys = { ANTHROPIC_API_KEY: KEY, GEMINI_API_KEY: KEY };
// A planner with no price and a cost limit: the command refuses and names the model.
const settings = (planner) =>
  [`MODEL_PLANNER=${planner}`, `ANTHROPIC_API_KEY=${KEY}`, 'REFLEXION_MAX_COST_USD=3',
    ...['MISTRAL', 'ACME'].flatMap((v) => [`${v}_API_KEY=${KEY}`, `${v}_BASE_URL=http://127.0.0.1:9`])].join('\n');

/** Runs the real command in a child that sees only temp settings files. */
async function command({ env = {}, args: more = [], stackEnvText, homeEnvText }) {
  const dir = await mkdtemp(path.join(TMP, 'case-'));
  const [stack, home] = [path.join(dir, 'stack'), path.join(dir, 'home', '.tech-lead-stack')];
  await Promise.all([mkdir(stack), mkdir(home, { recursive: true })]);
  if (stackEnvText) await writeFile(path.join(stack, '.env'), stackEnvText);
  if (homeEnvText) await writeFile(path.join(home, '.env'), homeEnvText);
  const childEnv = { PATH: process.env.PATH, TECH_LEAD_STACK_ROOT: stack, HOME: path.join(dir, 'home'), ...env };
  const args = ['--import', 'tsx', 'scripts/reflexion-loop.ts', 't', '--repo', dir, '--out', path.join(dir, 'out'), ...more];
  return spawnSync(process.execPath, args, { cwd: CORE, env: childEnv, encoding: 'utf8' });
}

const CASES = [
  ['reads the .env of the toolbox folder', { stackEnvText: settings('mistral/x') }, 'mistral/x'],
  ['reads ~/.tech-lead-stack/.env', { homeEnvText: settings('mistral/x') }, 'mistral/x'],
  ['the toolbox .env wins over the home one', { stackEnvText: settings('acme/y'), homeEnvText: settings('mistral/x') }, 'acme/y'],
  ['a real environment variable wins over both', { env: { MODEL_PLANNER: 'acme/y' }, stackEnvText: settings('mistral/x') }, 'acme/y'],
];
for (const [name, input, planner] of CASES) {
  it(name, async () => {
    const run = await command(input);
    assert.strictEqual(run.status, 4, run.stderr);
    assert.match(run.stderr, new RegExp(`no price is known for ${planner}\\.`));
    assert.ok(!run.stderr.includes(KEY) && !run.stdout.includes(KEY), 'a value was printed');
  });
}

it('takes its limit from the environment, and from the issue runner as the runner\'s own', async () => {
  const env = { ...keys, MISTRAL_API_KEY: KEY, MISTRAL_BASE_URL: 'http://127.0.0.1:9', MODEL_PLANNER: 'mistral/x', REFLEXION_MAX_COST_USD: '3' };
  const plain = await command({ env });
  const runner = await command({ env: { ...env, REFLEXION_COST_LIMIT_FROM: 'runner' } });
  assert.match(plain.stderr, /The cost limit comes from REFLEXION_MAX_COST_USD in the environment/);
  assert.match(runner.stderr, /The cost limit is set by the GitHub issue runner on every run/);
});

it('reads no settings file in the GitHub issue runner', async () => {
  const env = { REFLEXION_COST_LIMIT_FROM: 'runner' };
  const run = await command({ env, stackEnvText: settings('mistral/x'), homeEnvText: settings('mistral/x') });
  assert.notStrictEqual(run.status, 0);
  assert.doesNotMatch(run.stderr, /mistral/);
});

const CRITIQUE = { passed: false, score: 5, actionableFix: 'f', gstackDiagnosis: 5, atomicBatches: 5, productionEthos: 5, modernWeb: 5 };
const STATE = { version: 2, runId: 'r', brief: 'b', phase: 'AWAITING_ANSWERS', plan: 'p', critiques: [CRITIQUE], revision: 0,
  params: {}, usage: { totalTokens: 0, costUsd: 0, perPhase: [] }, createdAt: 'd', updatedAt: 'd' };

for (const [flag, value, range] of [['--max', 'abc', '0 to 10'], ['--max', '11', '0 to 10'], ['--threshold', '0', '1 to 10']]) {
  it(`refuses ${flag} ${value} with a clear error`, async () => {
    const run = await command({ env: keys, args: [flag, value] });
    assert.strictEqual(run.status, 4, run.stderr);
    assert.ok(run.stderr.includes(`[reflexion] error: ${flag} must be a whole number from ${range}. It is "${value}". Fix it, or leave it out to use the default.`), run.stderr);
  });
}

it('refuses an unknown --tier, naming the four tiers', async () => {
  const run = await command({ env: keys, args: ['--tier', 'nope'] });
  assert.strictEqual(run.status, 4, run.stderr);
  assert.ok(run.stderr.includes('[reflexion] error: --tier must be one of byo, local, sub-pro, sub-max. It is "nope".'), run.stderr);
});

it('says that a stop you asked for is a stop, not an error', async () => {
  const out = await mkdtemp(path.join(TMP, 'stop-'));
  await writeFile(path.join(out, 'state.json'), JSON.stringify(STATE));
  await writeFile(path.join(out, 'answers.yaml'), 'runId: "r"\ndirective: "stop"\n');
  const run = await command({ env: keys, args: ['--resume', out, '--answers', path.join(out, 'answers.yaml')] });
  assert.strictEqual(run.status, 3, run.stderr);
  assert.ok(run.stderr.includes('[reflexion] stopped: the answers asked to stop this run (directive: stop). This is not an error.'), run.stderr);
  assert.doesNotMatch(run.stderr, /\[reflexion\] error:/);
});

// Earlier sessions spent $4 of the run's $3 limit: the resume makes no call, and
// says so in place of scores and a verdict that would say nothing new. The models
// point at a closed port, so a call by mistake fails and is never a real one.
it('says the limit was reached before this resume, in place of the scores', async () => {
  const out = await mkdtemp(path.join(TMP, 'spent-'));
  const question = { id: 'q', target: 'plan', ref: '## A', question: '?', why: '!' };
  const state = { ...STATE, params: { passThreshold: 8, maxRevisions: 3, maxStructuralRepairs: 1, maxCostUsd: 3 },
    usage: { ...STATE.usage, allSessions: { totalTokens: 0, costUsd: 4 } },
    interview: { runId: 'r', revision: 0, recommendation: 'refine-plan', questions: [question] } };
  await writeFile(path.join(out, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(out, 'answers.yaml'), 'runId: "r"\ndecisions:\n  - id: "q"\n    answer: "x"\n');
  const models = { MODEL_PLANNER: 'claude-opus-4-6', MODEL_AUDITOR: 'gpt-6.1-sol', MODEL_ADJUDICATOR: 'claude-sonnet-4-6' };
  const env = { ANTHROPIC_API_KEY: KEY, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', OPENAI_API_KEY: KEY, OPENAI_BASE_URL: 'http://127.0.0.1:9', ...models };
  const run = await command({ env, args: ['--resume', out, '--answers', path.join(out, 'answers.yaml')] });
  assert.strictEqual(run.status, 3, run.stderr);
  assert.ok(run.stdout.includes('This run has already spent $4.00 of its $3.00 limit, over all sessions. Pass a higher --max-cost-usd to go on.'), run.stdout);
  assert.doesNotMatch(run.stdout, /Scores per revision|Final score|ADJUDICATOR VERDICT|Budget exceeded/);
  assert.ok(run.stdout.includes('Spent over all sessions of this run: $4.00 and 0 tokens.'), run.stdout);
});

// An earlier session used a model with no price, and this one made no call:
// the whole-run line still says the cost is unknown, not $0.00.
it('says the cost is unknown when an earlier session used a model with no price', async () => {
  const out = await mkdtemp(path.join(TMP, 'unpriced-'));
  const question = { id: 'q', target: 'plan', ref: '## A', question: '?', why: '!' };
  const state = { ...STATE, params: { passThreshold: 8, maxRevisions: 3, maxStructuralRepairs: 1, maxTotalTokens: 1000 },
    usage: { ...STATE.usage, unpricedModels: ['mistral/x'], allSessions: { totalTokens: 2000, costUsd: 0 } },
    interview: { runId: 'r', revision: 0, recommendation: 'refine-plan', questions: [question] } };
  await writeFile(path.join(out, 'state.json'), JSON.stringify(state));
  await writeFile(path.join(out, 'answers.yaml'), 'runId: "r"\ndecisions:\n  - id: "q"\n    answer: "x"\n');
  const models = { MODEL_PLANNER: 'claude-opus-4-6', MODEL_AUDITOR: 'gpt-6.1-sol', MODEL_ADJUDICATOR: 'claude-sonnet-4-6' };
  const env = { ANTHROPIC_API_KEY: KEY, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', OPENAI_API_KEY: KEY, OPENAI_BASE_URL: 'http://127.0.0.1:9', ...models };
  const run = await command({ env, args: ['--resume', out, '--answers', path.join(out, 'answers.yaml')] });
  assert.strictEqual(run.status, 3, run.stderr);
  assert.ok(run.stdout.includes('This run has already used 2,000 tokens of its 1,000-token limit'), run.stdout);
  assert.ok(run.stdout.includes('Spent over all sessions of this run: 2,000 tokens. The cost is unknown.'), run.stdout);
});

// The real command on a saved run with a $3 limit and one loop question. The
// model address is a local server that counts requests and refuses them;
// fetch to any other host fails, so no call by mistake is ever a real one.
async function savedRun({ ref, spent }) {
  let calls = 0;
  const server = http.createServer((req, res) => { calls += 1; req.resume(); res.writeHead(400).end('{}'); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  after(() => server.close());
  const out = await mkdtemp(path.join(TMP, 'saved-'));
  const question = { id: 'q', target: 'loop', ref, question: '?', why: '!' };
  const state = { ...STATE, params: { passThreshold: 8, maxRevisions: 3, maxStructuralRepairs: 1, maxCostUsd: 3 },
    usage: { ...STATE.usage, allSessions: { totalTokens: 0, costUsd: spent } },
    interview: { runId: 'r', revision: 0, recommendation: 'refine-plan', questions: [question] } };
  await writeFile(path.join(out, 'state.json'), JSON.stringify(state));
  const answers = path.join(out, 'answers.yaml');
  const models = { MODEL_PLANNER: 'claude-opus-4-6', MODEL_AUDITOR: 'gpt-6.1-sol', MODEL_ADJUDICATOR: 'claude-sonnet-4-6' };
  const env = { PATH: process.env.PATH, HOME: out, TECH_LEAD_STACK_ROOT: out, ANTHROPIC_API_KEY: KEY,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, OPENAI_API_KEY: KEY,
    OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}`, ...models };
  const guard = 'data:text/javascript,const f=globalThis.fetch;globalThis.fetch=(u,o)=>' +
    '{const h=new URL(u.url??String(u)).hostname;if(h!=="127.0.0.1")throw new Error("blocked "+h);return f(u,o)}';
  const resume = async (answer, more = []) => {
    await writeFile(answers, `runId: "r"\ndecisions:\n  - id: "q"\n    answer: "${answer}"\n`);
    return new Promise((done) => execFile(process.execPath,
      ['--import', 'tsx', '--import', guard, 'scripts/reflexion-loop.ts', '--repo', out, '--resume', out, '--answers', answers, ...more],
      { cwd: CORE, env }, (error, stdout, stderr) => done({ status: error ? error.code : 0, stdout, stderr })));
  };
  return { resume, calls: () => calls };
}

// A stop at a limit ends a session, not the run: after a loop answer, a resume
// with a higher limit goes on to a model call.
it('goes on after a stop at a limit when the next resume passes a higher limit', async () => {
  const run = await savedRun({ ref: 'passThreshold', spent: 4 });
  const first = await run.resume('7');
  assert.strictEqual(first.status, 3, first.stderr);
  assert.ok(first.stdout.includes('This run has already spent $4.00 of its $3.00 limit'), first.stdout);
  assert.strictEqual(run.calls(), 0);
  const second = await run.resume('7', ['--max-cost-usd', '10']);
  assert.ok(run.calls() > 0, `no model call: ${second.stdout}${second.stderr}`);
  assert.doesNotMatch(second.stderr, /blocked/);
});

// The answer set the limit ($1, $2 spent): the sentence says so, and its advice
// (answer with a higher value) goes on to a model call.
it('names the answer as the source of the limit, and its advice works', async () => {
  const run = await savedRun({ ref: 'maxCostUsd', spent: 2 });
  const first = await run.resume('1', ['--max-cost-usd', '10']);
  assert.strictEqual(first.status, 3, first.stderr);
  assert.ok(first.stdout.includes('This run has already spent $2.00 of its $1.00 limit, over all sessions. That limit came from your answer to a limit question: answer it with a higher value to go on. A --max-cost-usd you pass on the same resume caps that answer.'), first.stdout);
  assert.strictEqual(run.calls(), 0);
  const second = await run.resume('5');
  assert.ok(run.calls() > 0, `no model call: ${second.stdout}${second.stderr}`);
  assert.doesNotMatch(second.stderr, /blocked/);
});

// The settings files are the toolbox's own, wherever the command is started.
// A project the toolbox is linked into looks like a toolbox folder, and a
// plain project once fell back to three folders up: neither .env is read.
for (const linked of [true, false]) {
  it(`reads no .env of the ${linked ? 'linked' : 'plain'} project it is started in, through the real wrapper`, async () => {
    const top = await mkdtemp(path.join(TMP, 'project-'));
    const project = path.join(top, 'a', 'b', 'project');
    await mkdir(path.join(project, '.ai', linked ? 'skills' : 'x'), { recursive: true });
    await mkdir(path.join(project, '.agents', linked ? 'workflows' : 'x'), { recursive: true });
    const poison = 'REFLEXION_MAX_COST_USD=poisoned\n';
    await Promise.all([project, top].map((dir) => writeFile(path.join(dir, '.env'), poison)));
    const wrapper = path.join(CORE, '..', '..', 'scripts', 'reflexion-loop.sh');
    // --max-tokens abc ends the run with an error before any model is called.
    const env = { PATH: process.env.PATH, HOME: path.join(top, 'home') };
    const run = spawnSync('bash', [wrapper, 't', '--max-tokens', 'abc'], { cwd: project, env, encoding: 'utf8' });
    assert.strictEqual(run.status, 4, run.stderr);
    assert.doesNotMatch(run.stderr, /poisoned/);
    assert.match(run.stderr, /--max-tokens must be a whole number above 0/);
  });
}

it('refuses a REFLEXION_MAX_WALLCLOCK_MS it cannot read on the local tier', async () => {
  const run = await command({ env: { ...keys, REFLEXION_MAX_WALLCLOCK_MS: '10m' }, args: ['--tier', 'local'] });
  assert.strictEqual(run.status, 4, run.stderr);
  assert.match(run.stderr, /REFLEXION_MAX_WALLCLOCK_MS must be a whole number above 0, for example 600000\. It is "10m"\./);
});

// The tier reaches the engine: a sub-pro run rewrites the plan once, its
// tier's limit, not the --max default of 3. The models are a local server that
// answers in the chat completions format and counts the planner's calls.
it('a sub-pro run stops after the one rewrite its tier allows', async () => {
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { model } = JSON.parse(body);
      asked.push(model);
      const content = model === 'critic' ? JSON.stringify(CRITIQUE) : '# Plan';
      const choices = [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }];
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'c', object: 'chat.completion',
        created: 0, model, choices, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  after(() => server.close());
  const dir = await mkdtemp(path.join(TMP, 'tier-'));
  const url = `http://127.0.0.1:${server.address().port}`;
  const env = { PATH: process.env.PATH, HOME: dir, TECH_LEAD_STACK_ROOT: dir, MODEL_PLANNER: 'mistral/planner',
    MODEL_AUDITOR: 'acme/critic', MODEL_ADJUDICATOR: 'mistral/judge', ACME_CAN_CRITIQUE: '1',
    MISTRAL_API_KEY: KEY, MISTRAL_BASE_URL: url, ACME_API_KEY: KEY, ACME_BASE_URL: url };
  const args = ['--import', 'tsx', 'scripts/reflexion-loop.ts', 't', '--repo', dir, '--out', path.join(dir, 'out'), '--auto', '--tier', 'sub-pro'];
  const run = await new Promise((done) => execFile(process.execPath, args, { cwd: CORE, env },
    (error, stdout, stderr) => done({ status: error ? error.code : 0, stdout, stderr })));
  const passes = asked.filter((model) => model === 'planner').length - 1;
  assert.strictEqual(passes, 1, `sub-pro run made ${passes} passes, expected 1\n${run.stderr}`);
});
