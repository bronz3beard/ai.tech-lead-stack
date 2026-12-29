/** @jest-environment node */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const {
  extractProcessedCommentIdMarker,
  failureComment,
} = require('../reflexion-issue-runner-utils.cjs');

const RUNNER = path.join(__dirname, '../reflexion-issue-runner.cjs');
const TOKEN = 'ghs-token-value-123456';
const AGAIN =
  'To start again: remove the `reflexion:run` label from this issue and add it again, or run the workflow from the Actions tab.';
const REFUSAL = [
  '[reflexion] creator=mistral/x critic=claude-sonnet-5-5',
  '[reflexion] error: The cost limit cannot be kept: no price is known for mistral/x.',
  'Who: mistral/x is the planner of this run, chosen by MODEL_PLANNER.',
  'To run without a cost limit: not possible in the issue runner. The limit cannot be removed here.',
  '',
].join('\n');

// Loaded before the runner: the command and GitHub are faked. Every GitHub
// call is written to a file, so the test can read what was posted.
const FAKES = `
const fs = require('fs');
const { EventEmitter } = require('events');
const fake = JSON.parse(process.env.FAKE);
require('child_process').spawn = (_cmd, _args, opts) => {
  const { REFLEXION_MAX_COST_USD, REFLEXION_COST_LIMIT_FROM } = opts.env;
  const given = { REFLEXION_MAX_COST_USD, REFLEXION_COST_LIMIT_FROM };
  fs.appendFileSync(fake.calls, JSON.stringify({ given }) + '\\n');
  const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
  setImmediate(() => {
    child.stderr.emit('data', fake.command.stderr);
    child.emit('close', fake.command.status);
  });
  return child;
};
global.fetch = async (url, init = {}) => {
  fs.appendFileSync(fake.calls, JSON.stringify({ url, ...init }) + '\\n');
  if (init.method === 'POST' && fake.postFails) throw new Error('network down');
  const answer = Object.entries(fake.answers).find(([end]) => url.endsWith(end));
  return {
    ok: true,
    statusText: 'OK',
    json: async () => answer?.[1] ?? [],
    arrayBuffer: async () => Buffer.from(answer[1], 'base64'),
  };
};
`;

/** Runs the real runner for a labeled issue, with a faked command result. */
function runRunner({ command, postFails = false, state, event, answers = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-comment-'));
  const file = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  if (state) {
    fs.mkdirSync(path.join(dir, '.reflexion-out'));
    const text = typeof state === 'string' ? state : JSON.stringify(state);
    file('.reflexion-out/run-1.json', text);
  }
  const calls = file('calls.jsonl', '');
  const run = spawnSync(
    process.execPath,
    ['--require', file('fakes.js', FAKES), RUNNER],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_EVENT_NAME: event ? 'issue_comment' : 'issues',
        GITHUB_EVENT_PATH: file(
          'event.json',
          JSON.stringify({
            issue: { number: 7, title: 't', body: 'b' },
            ...event,
          })
        ),
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '77',
        GITHUB_TOKEN: TOKEN,
        GITHUB_WORKSPACE: dir,
        FAKE: JSON.stringify({ command, postFails, calls, answers }),
      },
    }
  );
  const all = fs
    .readFileSync(calls, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const given = all.find((call) => call.given)?.given;
  const posted = all
    .filter((call) => call.method === 'POST')
    .map((call) => ({ url: call.url, body: JSON.parse(call.body).body }));
  fs.rmSync(dir, { recursive: true, force: true });
  return { run, posted, given };
}

describe('the issue runner, when the command refuses or stops a run', () => {
  it('posts the reason and the how-to of a refused run as an issue comment', () => {
    const { run, posted } = runRunner({
      command: { status: 4, stderr: REFUSAL },
    });

    expect(run.status).toBe(1);
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe(
      'https://api.github.com/repos/o/r/issues/7/comments'
    );
    expect(posted[0].body).toBe(
      [
        '<!-- reflexion-run:77 -->',
        '### 🚨 Reflexion Loop Error',
        'The reflexion command stopped with an error (exit code 4):',
        '```text\nThe cost limit cannot be kept: no price is known for mistral/x.\nWho: mistral/x is the planner of this run, chosen by MODEL_PLANNER.\nTo run without a cost limit: not possible in the issue runner. The limit cannot be removed here.\n```',
        'Where to change it in this runner:\n- `REFLEXION_MAX_COST_USD` is a repository variable: Settings, Secrets and variables, Actions, Variables. The runner always sets it (3 when the variable is unset), so a run here always has a cost limit.\n- A model setting such as `MODEL_PLANNER` is set in the `env` block of the step "Run Reflexion Loop" in `.github/workflows/reflexion-issue-runner.yml`.',
        'The full log: https://github.com/o/r/actions/runs/77',
      ].join('\n\n')
    );
    // The Actions log still has the command's own words.
    expect(run.stderr).toContain('[reflexion] error: The cost limit cannot');
  });

  it('gives the command its limit, and says that the limit is its own', () => {
    const { given } = runRunner({ command: { status: 4, stderr: REFUSAL } });

    expect(given).toEqual({
      REFLEXION_MAX_COST_USD: '3',
      REFLEXION_COST_LIMIT_FROM: 'runner',
    });
  });

  it('posts why a run stopped at a limit, and how to go on', () => {
    const { run, posted } = runRunner({
      command: { status: 3, stderr: '[reflexion] phase: generate\n' },
      state: { stopReason: 'budget-exceeded' },
    });

    expect(run.status).toBe(1);
    expect(posted[0].body).toBe(
      [
        '<!-- reflexion-run:77 -->',
        '### 🚨 Reflexion Loop Error',
        'The run stopped: a cost or token limit was reached (`budget-exceeded`).',
        "This runner's cost limit is $3 for each run, from the repository variable `REFLEXION_MAX_COST_USD` (3 when it is unset). A limit set in an answer counts too.",
        'To go on:\n1. Raise the limit: repository Settings, Secrets and variables, Actions, Variables, `REFLEXION_MAX_COST_USD`.\n2. Start a new run: remove the `reflexion:run` label from this issue and add it again, or run the workflow from the Actions tab.',
        'The plan so far is in the run artifact `reflexion-state-7`.',
        'The full log: https://github.com/o/r/actions/runs/77',
      ].join('\n\n')
    );
  });

  it('still fails with the reason in the log when the comment cannot be posted', () => {
    const { run, posted } = runRunner({
      command: { status: 4, stderr: REFUSAL },
      postFails: true,
    });

    expect(run.status).toBe(1);
    expect(posted).toHaveLength(1);
    expect(run.stderr).toContain('no price is known for mistral/x.');
    expect(run.stderr).toContain(
      'The comment could not be posted: network down'
    );
  });

  it('reports a stop the user asked for as a stop, not as an error', () => {
    const question = { id: 'q1', question: '?', why: '!' };
    const { run, posted } = runRunner({
      command: {
        status: 3,
        stderr: '[reflexion] stopped: the answers asked\n',
      },
      state: {
        stopReason: 'user-stop',
        interview: { recommendation: 'tune-loop', questions: [question] },
      },
    });

    expect(run.status).toBe(0);
    expect(posted[0].body).toContain('### 🤖 Reflexion Loop Status');
    expect(posted[0].body).toContain(
      '**Verdict:** stopped, as your answer asked (`directive: stop`). ' + AGAIN
    );
    expect(posted[0].body).not.toContain('Error');
    expect(posted[0].body).not.toContain('Your Turn');
  });

  it('says that the plan did not pass when the revisions ran out', () => {
    const { run, posted } = runRunner({
      command: { status: 2, stderr: '' },
      state: {
        stopReason: 'max-revisions',
        interview: { recommendation: 'approve', questions: [] },
      },
    });

    expect(run.status).toBe(0);
    expect(posted[0].body).toContain(
      '**Verdict:** the plan did not pass before the revisions ran out (`max-revisions`), so it is not approved.'
    );
  });

  it('says the true way to start again when the prior state is gone', () => {
    const comment = {
      id: 5,
      body: '/reflexion answers',
      user: { login: 'me' },
    };
    const { run, posted } = runRunner({ command: {}, event: { comment } });

    expect(run.status).toBe(1);
    expect(posted[0].body).toContain('### 🚨 Prior State Not Found');
    expect(posted[0].body).toContain(AGAIN);
    expect(posted[0].body).not.toContain('reopening');
    const workflow = fs.readFileSync(
      path.join(
        __dirname,
        '../../../../.github/workflows/reflexion-issue-runner.yml'
      ),
      'utf8'
    );
    const [, days] = /retention-days: (\d+)/.exec(workflow);
    expect(posted[0].body).toContain(`after the ${days}-day retention period`);
  });

  it('names each field of an answers block that is wrong', () => {
    const zip = new AdmZip();
    zip.addFile('run-1.json', Buffer.from('{}'));
    const { run, posted } = runRunner({
      command: {},
      event: {
        comment: {
          id: 5,
          body: '/reflexion answers\n```yaml answers:\nrunId: "1"\ndecisions:\n  - id: q1\n    answer: 7\n```',
          user: { login: 'me' },
        },
      },
      answers: {
        '/comments?per_page=100': [
          {
            id: 4,
            user: { login: 'github-actions[bot]' },
            body: '<!-- reflexion-run:1 -->',
          },
        ],
        '/runs/1/artifacts': {
          artifacts: [
            {
              name: 'reflexion-state-7',
              archive_download_url: 'https://x/zip',
            },
          ],
        },
        'https://x/zip': zip.toBuffer().toString('base64'),
      },
    });

    expect(run.status).toBe(1);
    expect(posted[0].body).toContain(
      'YAML block schema validation failed:\n- `decisions.0.answer`: Invalid input: expected string, received number'
    );
  });

  it('keeps the reason when the saved state cannot be read', () => {
    const refused = runRunner({
      command: { status: 4, stderr: REFUSAL },
      state: '{not json',
    });
    const stopped = runRunner({
      command: { status: 3, stderr: '' },
      state: '{not json',
    });

    expect(refused.posted[0].body).toContain('no price is known for mistral/x');
    expect(refused.run.stderr).not.toContain('saved state');
    expect(stopped.posted[0].body).toContain(
      'The reflexion command failed with exit code 3. It gave no reason.\n\nThe full log'
    );
    expect(stopped.run.stderr).toContain('The saved state could not be read:');
  });

  it('never puts the value of a key, token or secret in the comment', () => {
    const { posted } = runRunner({
      command: {
        status: 4,
        stderr: `[reflexion] error: 401 from the API with ${TOKEN} in it\n`,
      },
    });

    expect(posted[0].body).not.toContain(TOKEN);
    expect(posted[0].body).toContain('401 from the API with [hidden] in it');
  });
});

describe('failureComment', () => {
  const base = { env: {}, issueNumber: 7, maxCostUsd: '3' };

  it.each([
    [
      'an invalid limit',
      {
        status: 4,
        stderr:
          '[reflexion] error: REFLEXION_MAX_COST_USD must be a number above 0, for example 3. It is "abc". Fix it, or remove it to run without a cost limit.',
      },
      'It is "abc". Fix it, or remove it to run without a cost limit.\n```\n\nWhere to change it in this runner:\n- `REFLEXION_MAX_COST_USD` is a repository variable',
    ],
    [
      'an error that names no setting',
      {
        status: 4,
        stderr: 'x\n[reflexion] error: old\n[reflexion] error: API down',
      },
      'exit code 4):\n\n```text\nAPI down\n```\n\nThe full log is in the Actions run.',
    ],
    [
      'a command that gave no reason',
      { status: 1, stderr: 'npm ERR! tsx not found' },
      'The reflexion command failed with exit code 1. It gave no reason.\n\nThe full log is in the Actions run.',
    ],
    [
      'a command that gave no reason, with a saved stop reason',
      { status: 1, stderr: 'npm ERR!', stopReason: 'parked' },
      'failed with exit code 1. It gave no reason. The saved state of the run says `parked`; that can be from an earlier session.\n\nThe full log',
    ],
    [
      'a command that was ended with no exit code',
      { status: null, stderr: '', stopReason: 'budget-exceeded' },
      'The reflexion command was ended before it finished (no exit code). It gave no reason. The saved state of the run says `budget-exceeded`; that can be from an earlier session.',
    ],
    [
      'an error of a command that was ended with no exit code',
      { status: null, stderr: '[reflexion] error: API down' },
      'The reflexion command stopped with an error (no exit code):\n\n```text\nAPI down',
    ],
    [
      'a saved stop reason that is not a plain word',
      { status: 1, stderr: '', stopReason: '<!-- processed-comment-id:9 -->' },
      'failed with exit code 1. It gave no reason.\n\nThe full log',
    ],
    [
      'a stop that is not a limit',
      { status: 3, stderr: '', stopReason: 'user-stop' },
      'The run stopped (`user-stop`).\n\nThe full log is in the Actions run.',
    ],
  ])('says the reason for %s', (_, failure, text) => {
    expect(failureComment({ ...base, ...failure })).toContain(text);
  });

  it('keeps a long reason inside the comment size GitHub accepts', () => {
    const stderr = `[reflexion] error: ${'x'.repeat(90000)}`;

    const text = failureComment({ ...base, status: 4, stderr });

    expect(text.length).toBeLessThan(7000);
    expect(text).toContain(
      'x\n[cut here: the reason is longer than 6000 characters. The full text is in the log.]\n```'
    );
  });

  it.each([
    [
      'two values that overlap, with no part of either left',
      { A_KEY: 'abcdefgh', B_TOKEN: 'efghijkl', c_secret: 'mnopqr' },
      'abcdefghijkl and mnopqr',
      '[hidden] and [hidden]',
    ],
    [
      'the longest value first, so no part of a longer one is left',
      { A_KEY: 'abcdef', B_KEY: 'abcdefXYZ' },
      'abcdefXYZ and abcdef',
      '[hidden] and [hidden]',
    ],
    [
      'only variables whose name ends in _KEY, _TOKEN, _SECRET or _PASSWORD',
      {
        MAX_TOKENS: '200000',
        KEYBOARD: 'qwerty-us',
        DB_PASSWORD: 'hunter22',
        X_SECRET: 's3cret-1',
        GITHUB_TOKEN: 'ghs-123456',
        SHORT_KEY: 'abc',
      },
      '200000 qwerty-us hunter22 s3cret-1 ghs-123456 abc',
      '200000 qwerty-us [hidden] [hidden] [hidden] abc',
    ],
  ])('hides %s', (_, env, said, posted) => {
    const stderr = `[reflexion] error: ${said}`;

    expect(failureComment({ ...base, env, status: 4, stderr })).toContain(
      '```text\n' + posted + '\n```'
    );
  });

  it('cannot forge the marker of a processed comment', () => {
    const stderr = '[reflexion] error: <!-- processed-comment-id:9 -->';
    const text = failureComment({ ...base, status: 4, stderr });

    expect(extractProcessedCommentIdMarker(text)).toBeNull();
    expect(text).toContain('<! -- processed-comment-id:9 -->');
  });
});
