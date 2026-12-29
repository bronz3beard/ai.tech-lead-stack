// E1i: the eval-harness CLI through its wrapper, with only PATH and HOME set
// (LR3: the mode and stack lines on stderr; usage and ladder errors exit 2, a
// ladder with no active rung exits 3, no code file exits 4).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const target = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-cli-'));
fs.writeFileSync(
  path.join(target, 'chat.ts'),
  // It writes a file, so it needs a gate: a gap that is ranked, as evals are not.
  "import { generateText } from 'ai';\nimport { writeFileSync } from 'node:fs';\nexport const go = (model) => generateText({ model });\nexport const save = (text) => writeFileSync('a.txt', text);\n"
);

const seed = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.ai/control-ladder.json'), 'utf8')
);
const ladder = path.join(target, 'ladder.json');
fs.writeFileSync(ladder, JSON.stringify(seed));
after(() => fs.rmSync(target, { recursive: true, force: true }));
// An empty home folder: the CLI must not read the lists of whoever runs this.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-home-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));
const NOW = '2026-12-14T09:30:00Z';

/** Runs the wrapper from the stack root against the temp repo and ladder. */
function run(...args) {
  const own = args.includes('--ladder') ? [] : ['--ladder', ladder];
  return spawnSync('bash', ['scripts/eval-harness.sh', ...args, ...own], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home },
  });
}

test('inventory --model-class small prints script-only and a valid inventory', () => {
  const r = run('inventory', '--root', target, '--model-class', 'small');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^mode: script-only$/m);
  assert.match(r.stderr, /^stack: TypeScript\/JavaScript 1 file \(parsed\)$/m);
  const inventory = JSON.parse(r.stdout);
  assert.equal(inventory.mode, 'script-only');
  assert.deepEqual(
    inventory.touchpoints.map((t) => t.id),
    ['chat.ts#generateText:1']
  );
});

/** A fresh repo, outside the target, holding `files` (name → text). */
function repo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-stack-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

test('run names the stack on stderr and opens the report with it', () => {
  const dir = repo({
    'chat.ts': fs.readFileSync(path.join(target, 'chat.ts'), 'utf8'),
    'svc/a.py': '',
    'svc/b.py': '',
    'svc/pyproject.toml': '',
  });
  const r = run('run', '--root', dir, '--now', '2026-12-15T00:00:00Z');
  assert.equal(r.status, 0, r.stderr);
  assert.match(
    r.stderr,
    /^stack: Python 2 files \(SDK rules\), TypeScript\/JavaScript 1 file \(parsed\)$/m
  );
  const report = fs.readFileSync(
    path.join(dir, '.tls/output/eval-harness/2026-12-15/report.md'),
    'utf8'
  );
  assert.match(report, /^## Stack$/m);
  assert.match(report, /^In Python \(2 files\) the script confirms/m);
});

test('run on code without AI says so, with no empty table for it', () => {
  const dir = repo({ 'sum.ts': 'export const sum = 1 + 1;\n' });
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  const file = '.tls/output/eval-harness/2026-12-14/report.md';
  const report = fs.readFileSync(path.join(dir, file), 'utf8');
  assert.equal(report.split('\n')[2], 'No place that uses AI was found.');
  assert.match(report, /## Where AI is used\n\nNo place that uses AI/);
});

for (const command of ['inventory', 'run']) {
  test(`${command} exits 4 when there is no code file here`, () => {
    const dir = repo({
      'README.md': 'Calls https://api.openai.com/v1/responses\n',
      'pyproject.toml': '',
      'tests/test_a.py': 'import openai\n',
    });
    const r = run(command, '--root', dir);
    assert.equal(r.status, 4, r.stderr);
    assert.match(
      r.stderr,
      /no code file was read here \(tests are left out\): Python 1 file \(SDK rules\)\. A report would look clean while covering nothing\./
    );
    assert.equal(r.stdout, '');
    assert.equal(fs.existsSync(path.join(dir, '.ai')), false);
  });
}

test('inventory covers a repository without TypeScript or JavaScript', () => {
  const dir = repo({
    'app.py': 'import ollama\nollama.chat(model="gemma3:4b")\n',
    'ask.lua': 'post("https://api.openai.com/v1/responses")\n',
  });
  const r = run('inventory', '--root', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    JSON.parse(r.stdout).touchpoints.map((t) => [t.id, t.provider.locality]),
    [
      ['app.py#chat:1', 'local'],
      ['ask.lua#endpoint:1', 'cloud'],
    ]
  );
});

for (const [name, dir] of [
  ['a missing folder', () => path.join(target, 'nope')],
  ['a file', () => path.join(target, 'chat.ts')],
])
  test(`--root with ${name} exits 2 with one plain line`, () => {
    for (const command of ['run', 'inventory', 'summary']) {
      const r = run(command, '--root', dir());
      assert.equal(r.status, 2, r.stderr);
      assert.equal(r.stderr, `--root: no folder at ${dir()}\n`);
    }
  });

test('inventory --model-class large prints full', () => {
  const r = run('inventory', '--root', target, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^mode: full$/m);
  assert.equal(JSON.parse(r.stdout).mode, 'full');
});

for (const [name, args, message] of [
  ['a bad class', ['inventory', '--model-class', 'medium'], /not a class/],
  ['an unknown command', ['promote'], /usage: eval-harness/],
  ['an unknown flag', ['inventory', '--nope'], /usage: eval-harness/],
]) {
  test(`${name} is a usage error (exit 2)`, () => {
    const r = run(...args, '--root', target);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.stdout, '');
  });
}

test('the usage line names a place, and no internal word but the flag', () => {
  const usage = run('promote').stderr.split('\n').at(-2);
  assert.match(usage, /show <place>\|pass-prompt <place>\|pass-wrap <place>/);
  assert.doesNotMatch(
    usage.replaceAll('--ladder', ''),
    /touchpoint|\brungs?\b|ladder|blast/i
  );
});

test('a ladder with no active rung exits 3', () => {
  const file = path.join(target, 'no-active.json');
  const rungs = seed.rungs.filter((r) => r.status === 'proposed');
  fs.writeFileSync(file, JSON.stringify({ ...seed, rungs }));
  const r = run('inventory', '--root', target, '--ladder', file);
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /no check in this list is switched on/);
  assert.equal(r.stdout, '');
});

for (const [name, text] of [
  ['an invalid', JSON.stringify({ version: 1 })],
  ['a non-JSON', '{'],
]) {
  test(`${name} ladder exits 2`, () => {
    const file = path.join(target, 'bad.json');
    fs.writeFileSync(file, text);
    const r = run('inventory', '--root', target, '--ladder', file);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /^the list of checks \(--ladder\): /m);
    assert.equal(r.stdout, '');
  });
}

// E2h: `run` writes graph.json under the dated output folder.
const graphFile = path.join(
  target,
  '.tls/output/eval-harness/2026-12-14/graph.json'
);

test('run --now twice writes byte-identical graph.json and report.md', () => {
  const reportFile = path.join(path.dirname(graphFile), 'report.md');
  const first = run('run', '--root', target, '--now', NOW);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, `graph: ${graphFile}\nreport: ${reportFile}\n`);
  const bytes = [graphFile, reportFile].map((f) => fs.readFileSync(f));
  const second = run('run', '--root', target, '--now', NOW);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(
    [graphFile, reportFile].map((f) => fs.readFileSync(f)),
    bytes
  );
  assert.equal(JSON.parse(bytes[0]).generatedAt, '2026-12-14T09:30:00.000Z');
  assert.match(String(bytes[1]), /^# eval-harness report$/m);
  assert.doesNotMatch(String(bytes[1]), /<!-- model:/);
});

for (const kind of ['a link', 'a file']) {
  test(`run with .tls as ${kind} exits 2 with one plain line`, () => {
    const own = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-tls-'));
    fs.copyFileSync(path.join(target, 'chat.ts'), path.join(own, 'chat.ts'));
    const victim = path.join(own, 'victim');
    fs.mkdirSync(victim);
    const tls = path.join(own, '.tls');
    if (kind === 'a link') fs.symlinkSync(victim, tls);
    else fs.writeFileSync(tls, 'not a folder');
    const r = run('run', '--root', own, '--now', NOW);
    assert.equal(r.status, 2, r.stderr);
    assert.equal(
      r.stderr.trim().split('\n').at(-1),
      `run: ${tls} is a link or a file, not a folder: remove or rename it, then try again`
    );
    assert.equal(r.stdout, '');
    assert.deepEqual(fs.readdirSync(victim), []);
    fs.rmSync(own, { recursive: true, force: true });
  });
}

for (const [name, args, message] of [
  ['an unknown run flag', ['run', '--nope'], /usage: eval-harness/],
  ['a bad --now', ['run', '--now', 'yesterday'], /--now: /],
]) {
  test(`${name} is a usage error (exit 2)`, () => {
    const r = run(...args, '--root', target);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.stdout, '');
  });
}

test('a ladder missing a required-controls rung exits 2', () => {
  const file = path.join(target, 'no-eval.json');
  const rungs = seed.rungs.filter((r) => r.id !== 'CL-EVAL');
  fs.writeFileSync(file, JSON.stringify({ ...seed, rungs }));
  const r = run('run', '--root', target, '--ladder', file, '--now', NOW);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /not in the list of checks: CL-EVAL/);
});

test('summary --max-bytes 2000 prints the latest ranked gaps within the cap', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const r = run('summary', '--root', target, '--max-bytes', '2000');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Buffer.byteLength(r.stdout.trimEnd()) <= 2000, r.stdout);
  const out = JSON.parse(r.stdout);
  const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  assert.equal(out.generatedAt, graph.generatedAt);
  assert.equal(out.gapCount, graph.gaps.length);
  assert.deepEqual(out.gaps, graph.gaps.slice(0, out.gaps.length));
  const dropped = out.truncated.find((t) => t.field === 'gaps')?.dropped ?? 0;
  assert.equal(out.gaps.length + dropped, out.gapCount);
});

test('summary drops couldNotSee, then checks, before any ranked gap', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const full = run('summary', '--root', target, '--max-bytes', '1000000');
  const size = Buffer.byteLength(full.stdout.trimEnd());
  const r = run('summary', '--root', target, '--max-bytes', String(size - 1));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(
    out.truncated.map((t) => t.field),
    ['couldNotSee'],
    r.stdout
  );
  assert.equal(out.gaps.length, out.gapCount);
});

test('summary opens with at most ten grouped entries and cuts them last', () => {
  const call =
    "import { generateText } from 'ai';\nimport { writeFile } from 'node:fs/promises';\nexport const go = (model) => (writeFile('x', 'y'), generateText({ model }));\n";
  const dir = repo(
    Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`part${i}/chat.ts`, call])
    )
  );
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  const summary = (bytes) => {
    const r = run('summary', '--root', dir, '--max-bytes', String(bytes));
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Buffer.byteLength(r.stdout.trimEnd()) <= bytes, r.stdout);
    return JSON.parse(r.stdout);
  };
  const all = summary(1000000);
  assert.equal(all.top?.length, 10);
  assert.ok(all.entryCount > 10);
  assert.equal(all.top[0].places, 1);
  assert.ok(all.top.every((e) => e.need === 'harness'));
  // The evals to add are not among the entries, and counted.
  assert.ok(all.evalsToAdd > 0);
  assert.equal(
    all.evalsToAdd,
    all.gaps.filter((g) => /^CL-(EVAL|JUDGE)$/.test(g.requirement)).length
  );
  // Room for the entries and nothing else, less one byte: one entry goes.
  const cut = ['couldNotSee', 'gaps'].map((field) => ({
    field,
    kept: 0,
    dropped: all[field].length,
  }));
  const bare = { ...all, couldNotSee: [], gaps: [], truncated: cut };
  const least = summary(Buffer.byteLength(JSON.stringify(bare)) - 1);
  assert.deepEqual(
    least.truncated.map((t) => t.field),
    ['couldNotSee', 'gaps', 'top']
  );
  assert.deepEqual(least.gaps, []);
  assert.deepEqual(least.top, all.top.slice(0, least.top.length));
  assert.ok(least.top.length >= 8, 'only the last entries go');
});

test('summary says which files were not checked, also when the lists are cut', () => {
  const dir = repo({
    'a.py': 'from langchain_openai import ChatOpenAI\n',
    'b.ts':
      "import { Agent } from '@mastra/core/agent';\nimport { ChatOpenAI } from '@langchain/openai';\n",
    'c.go': 'package c\n\nimport "github.com/tmc/langchaingo/llms"\n',
    'd.rb': 'require "ruby_llm"\n',
  });
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  const summary = (bytes) => {
    const r = run('summary', '--root', dir, '--max-bytes', String(bytes));
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const all = summary(1000000);
  assert.equal(all.gapCount, 0);
  assert.deepEqual(all.notChecked, {
    files: 4,
    first: [
      { file: 'a.py', names: ['langchain'] },
      { file: 'b.ts', names: ['@langchain/openai', '@mastra/core'] },
      { file: 'c.go', names: ['github.com/tmc/langchaingo'] },
    ],
  });
  const bare = Buffer.byteLength(JSON.stringify({ ...all, couldNotSee: [] }));
  const cut = summary(bare + 100);
  assert.doesNotMatch(cut.couldNotSee.join('\n'), /imports/);
  assert.deepEqual(cut.notChecked, all.notChecked);
});

test('summary has no such file for a project the rules can read', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const r = run('summary', '--root', target);
  assert.deepEqual(JSON.parse(r.stdout).notChecked, { files: 0, first: [] });
});

test('summary exits 41 when even the fixed fields exceed --max-bytes', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const r = run('summary', '--root', target, '--max-bytes', '50');
  assert.equal(r.status, 41, r.stderr);
  assert.match(r.stderr, /the cap is 50/);
  assert.equal(r.stdout, '');
});

test('summary without a graph.json exits 2', () => {
  const empty = fs.mkdtempSync(path.join(target, 'empty-'));
  const r = run('summary', '--root', empty);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no graph\.json .*; run `eval-harness run` first/);
});

test('summary rejects a --max-bytes that is not a positive integer (exit 2)', () => {
  const r = run('summary', '--root', target, '--max-bytes', '0');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /--max-bytes: /);
});

test('show prints one touchpoint subgraph from the latest graph', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const id = 'chat.ts#generateText:1';
  const r = run('show', id, '--root', target, '--max-bytes', '8000');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Buffer.byteLength(r.stdout.trimEnd()) <= 8000, r.stdout);
  const out = JSON.parse(r.stdout);
  const graph = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
  assert.deepEqual(out.touchpoint, graph.touchpoints[0]);
  const gaps = graph.gaps.filter((g) => g.touchpointId === id);
  assert.deepEqual(out.gaps, gaps.slice(0, out.gaps.length));
  assert.ok(out.gaps.length > 0);
});

test('show gives the code to build for each gap and unknown check', () => {
  const dir = repo({
    'src/chat.ts':
      "import { generateText } from 'ai';\nimport { writeFile } from 'node:fs/promises';\nexport const go = (model) => (writeFile('x', 'y'), generateText({ model }));\n",
  });
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  const show = (bytes) => {
    const id = `src/${ID}`;
    const r = run('show', id, '--root', dir, '--max-bytes', String(bytes));
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const { touchpoint, gaps, notes, solutions, truncated } = show(50000);
  assert.deepEqual(truncated, []);
  assert.deepEqual(
    (solutions ?? []).map((s) => [s.requirement, s.state]),
    [
      ...gaps.map((g) => [g.requirement, 'missing']),
      ...notes.map((n) => [n.rung, 'could not tell']),
    ]
  );
  assert.ok(gaps.length > 1 && notes.length > 0);
  const find = (id) => solutions.find((s) => s.requirement === id);
  const made = find('CL-EVAL').files.find(
    (f) => f.path === 'evals/src--chat.mts'
  );
  assert.match(made.code, /from '\.\.\/src\/chat\.js'/);
  assert.equal(find('CL-TYPE').files[0].path, 'src/chat.ts:3');
  assert.ok(solutions.every((s) => s.need && s.title && s.doneWhen));
  // The cap takes the code before the gaps: code without its gap helps nobody.
  const tight = show(5000);
  assert.deepEqual(tight.gaps, gaps);
  assert.ok(tight.solutions.length < solutions.length);
  assert.deepEqual(tight.solutions, solutions.slice(0, tight.solutions.length));
  const least = show(Buffer.byteLength(JSON.stringify({ touchpoint, gaps })));
  assert.deepEqual(least.solutions, []);
  assert.deepEqual(least.gaps, gaps.slice(0, least.gaps.length));
  assert.ok(least.gaps.length < gaps.length);
});

test('show writes the code with the names and folders of the project', () => {
  const dir = repo({
    'package.json': '{"name":"top","scripts":{"test":"echo none"}}',
    'shop/go.mod': 'module example.com/shop\n',
    'shop/ask/client.go': `package assistant

import (
	"os"

	"github.com/openai/openai-go/v3"
)

var client = openai.NewClient()

func Ask(prompt string) error {
	r, err := client.Responses.New(ctx, params(prompt))
	if err != nil {
		return err
	}
	return os.WriteFile("answer.txt", []byte(r.OutputText()), 0o600)
}
`,
    'web/package.json': '{"name":"web","scripts":{"test":"jest tests/"}}',
    'web/src/ask.ts': `import { writeFileSync } from 'node:fs';
import { streamText } from 'ai';
export const ask = async (model, prompt) =>
  writeFileSync('a.txt', await streamText({ model, prompt }).text);
`,
  });
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  /** The files of each recipe for a place, by its check. */
  const shown = (id) => {
    const r = run('show', id, '--root', dir, '--max-bytes', '20000');
    assert.equal(r.status, 0, r.stderr);
    return Object.fromEntries(
      JSON.parse(r.stdout).solutions.map((s) => [
        s.requirement,
        Object.fromEntries(s.files.map((f) => [f.path, f.code])),
      ])
    );
  };
  const JOB = '.github/workflows/ai-checks.yml';

  const go = shown('shop/ask/client.go#Responses.New:1');
  assert.match(
    go['CL-GATE']['shop/ask/client_test.go'] ?? '',
    /^package assistant$/m
  );
  assert.match(go['CL-GATE'][JOB], /working-directory: "shop"/);
  const [program] = Object.entries(go['CL-EVAL']).filter(([f]) =>
    /^shop\/evals\/.*\.go$/.test(f)
  );
  assert.match(program?.[1] ?? '', /assistant "example\.com\/shop\/ask"/);

  const web = shown('web/src/ask.ts#streamText:1');
  assert.match(web['CL-GATE'][JOB], /working-directory: "web"/);
  assert.match(
    web['CL-GATE']['web/src/ask.test.ts'],
    /runs only the tests in `tests\/`/
  );
  assert.match(web['CL-TYPE']['web/src/ask.ts:4'], /give the stream on/);
});

test('show says why a check could not be told, inside the cap', () => {
  const own = path.join(target, 'own');
  fs.mkdirSync(own);
  fs.writeFileSync(
    path.join(own, 'chat.ts'),
    "import { generateText } from 'ai';\nimport { writeFile } from 'node:fs/promises';\nexport const go = (model) => (writeFile('x', 'y'), generateText({ model }));\n"
  );
  assert.equal(run('run', '--root', own, '--now', NOW).status, 0);
  const show = (bytes) => {
    const r = run('show', ID, '--root', own, '--max-bytes', String(bytes));
    assert.equal(r.status, 0, r.stderr);
    assert.ok(Buffer.byteLength(r.stdout.trimEnd()) <= bytes, r.stdout);
    return JSON.parse(r.stdout);
  };
  const out = show(20_000); // room for the code to build, which is cut last
  assert.deepEqual(out.notes, [
    {
      touchpointId: ID,
      rung: 'CL-TYPE',
      state: 'unknown',
      evidence: ['chat.ts:3'],
    },
  ]);
  const { truncated } = show(Buffer.byteLength(JSON.stringify(out)) - 1);
  assert.deepEqual(
    truncated.find((t) => t.field === 'notes'),
    { field: 'notes', kept: 0, dropped: 1 }
  );
  fs.rmSync(own, { recursive: true });
});

for (const [name, args, message] of [
  ['an unknown place', ['show', 'nope.ts#x:1'], /no place nope\.ts#x:1/],
  ['show without an id', ['show'], /usage: eval-harness/],
]) {
  test(`${name} exits 2`, () => {
    assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
    const r = run(...args, '--root', target);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.stdout, '');
  });
}

// E3b2: full-mode model passes. `pass-prompt` writes the exact prompt.
const passesDir = path.join(path.dirname(graphFile), 'passes');
const ID = 'chat.ts#generateText:1';

/** Runs `run` and `pass-prompt` on a repo of one place; returns the prompt. */
function promptFor(files, id) {
  const dir = repo(files);
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  const r = run('pass-prompt', id, '--root', dir, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  return fs.readFileSync(r.stdout.trim().replace(/^prompt: /, ''), 'utf8');
}
const CALL = fs.readFileSync(path.join(target, 'chat.ts'), 'utf8');

test('pass-prompt shows the code of the place', () => {
  const text = promptFor({ 'chat.ts': CALL }, ID);
  assert.match(text, /^export const go = \(model\) => generateText/m);
});

for (const [name, file, extra, reason] of [
  ['git ignores', 'chat.ts', { '.gitignore': 'chat.ts\n' }, /git ignores it/],
  ['looks like an environment file', '.env.ts', {}, /can hold secrets/],
]) {
  test(`pass-prompt does not show the code of a file that ${name}`, () => {
    const text = promptFor(
      { [file]: CALL, ...extra },
      `${file}#generateText:1`
    );
    assert.match(text, /^No code is shown: /m);
    assert.match(text, reason);
    assert.doesNotMatch(text, /export const go/);
  });
}

test('a key written at the call is in no output, also when git ignores the file', () => {
  const own = `import { generateText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
export const go = (prompt) =>
  generateText({ model: createOpenAI({ apiKey: '${SECRET}', baseURL: 'http://localhost:11434/v1' })('m'), prompt });
`;
  const other = own.replace(/createOpenAI\((\{.*?\})\)\('m'\)/, 'make($1)');
  assert.match(other, /model: make\(\{ apiKey/);
  const local = `export const x = createOpenAI({ baseURL: 'http://localhost:11434' });\n`;
  for (const files of [
    { 'chat.ts': own },
    { 'chat.ts': `${other}${local}`, '.gitignore': 'chat.ts\n' },
  ]) {
    const dir = repo(files);
    const text = promptFor(files, ID);
    assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
    const graph = path.join(dir, path.relative(target, graphFile));
    for (const out of [
      text,
      fs.readFileSync(graph, 'utf8'),
      run('show', ID, '--root', dir).stdout,
    ])
      assert.ok(out.includes('chat.ts') && !out.includes(SECRET), out);
  }
});

test('pass-prompt does not show a file that the list in your home folder ignores', () => {
  const list = path.join(home, '.config/git/ignore');
  fs.mkdirSync(path.dirname(list), { recursive: true });
  fs.writeFileSync(list, 'chat.ts\n');
  try {
    assert.match(promptFor({ 'chat.ts': CALL }, ID), /git ignores it/);
  } finally {
    fs.rmSync(list);
  }
  assert.doesNotMatch(promptFor({ 'chat.ts': CALL }, ID), /git ignores it/);
});

test('summary names the places for the model step in full mode', () => {
  const full = ['--model-class', 'large'];
  assert.equal(run('run', '--root', target, '--now', NOW, ...full).status, 0);
  const r = run('summary', '--root', target);
  assert.deepEqual(JSON.parse(r.stdout).modelChecks, [ID]);
  const small = ['--now', NOW, '--model-class', 'small'];
  assert.equal(run('run', '--root', target, ...small).status, 0);
  const none = run('summary', '--root', target);
  assert.equal(JSON.parse(none.stdout).modelChecks, undefined);
  // Nothing to check: the skill then skips the model step.
  const dir = repo({ 'sum.ts': 'export const sum = 1 + 1;\n' });
  assert.equal(run('run', '--root', dir, '--now', NOW, ...full).status, 0);
  const empty = run('summary', '--root', dir);
  assert.deepEqual(JSON.parse(empty.stdout).modelChecks, []);
});

test('pass-prompt does not follow a link that took the place of the file', () => {
  const dir = repo({ 'chat.ts': CALL });
  assert.equal(run('run', '--root', dir, '--now', NOW).status, 0);
  fs.rmSync(path.join(dir, 'chat.ts'));
  fs.symlinkSync(secretFile(), path.join(dir, 'chat.ts'));
  const r = run('pass-prompt', ID, '--root', dir, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  const file = r.stdout.trim().replace(/^prompt: /, '');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^No code is shown: it is a link/m);
  assert.doesNotMatch(text, new RegExp(SECRET));
});

test('pass-prompt writes the same prompt file twice for the same graph', () => {
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const first = run(
    'pass-prompt',
    ID,
    '--root',
    target,
    '--model-class',
    'large'
  );
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /^mode: full$/m);
  const file = first.stdout.trim().replace(/^prompt: /, '');
  assert.equal(path.dirname(file), passesDir);
  assert.match(path.basename(file), /\.prompt\.txt$/);
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes(ID));
  run('pass-prompt', ID, '--root', target, '--model-class', 'large');
  assert.equal(fs.readFileSync(file, 'utf8'), text);
});

for (const [name, args, message] of [
  [
    'pass-prompt in script-only mode',
    ['pass-prompt', ID, '--model-class', 'small'],
    /full mode only/,
  ],
  [
    'pass-prompt for a touchpoint outside the first entries',
    ['pass-prompt', 'nope.ts#x:1', '--model-class', 'large'],
    /not one of the first places/,
  ],
]) {
  test(`${name} exits 2`, () => {
    assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
    const r = run(...args, '--root', target);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
  });
}

// E3b2: `merge` validates pass files once, then drops (the one-retry rule).
const reportFile = path.join(path.dirname(graphFile), 'report.md');
const QUOTE = 'export const go = (model) => generateText({ model });';
/** A fresh run and prompt; returns the pass file path and its valid body. */
function freshPass() {
  fs.rmSync(passesDir, { recursive: true, force: true });
  assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
  const r = run('pass-prompt', ID, '--root', target, '--model-class', 'large');
  const prompt = r.stdout.trim().replace(/^prompt: /, '');
  const promptSha256 = createHash('sha256')
    .update(fs.readFileSync(prompt))
    .digest('hex');
  const file = prompt.replace(/\.prompt\.txt$/, '.json');
  const body = { schemaVersion: 2, touchpointId: ID, promptSha256 };
  return { file, body: { ...body, verdict: 'true', quote: QUOTE } };
}
const merge = (cls = 'large') =>
  run('merge', '--root', target, '--model-class', cls);

test('merge puts a valid pass in a model block and leaves no attempts file', () => {
  const { file, body } = freshPass();
  fs.writeFileSync(file, JSON.stringify(body));
  const r = merge();
  assert.equal(r.status, 0, r.stderr);
  const report = fs.readFileSync(reportFile, 'utf8');
  const block = report.split(`<!-- model:${ID} -->`)[1] ?? '';
  assert.ok(block.startsWith(`**true**, \`${QUOTE}\`<!-- /model -->`), block);
  assert.ok(!fs.existsSync(path.join(passesDir, 'attempts.json')));
});

test('merge fails an invalid pass once (exit 1), then drops it (exit 0)', () => {
  const { file, body } = freshPass();
  const other = { ...body, quote: 'const made = up();' };
  fs.writeFileSync(file, JSON.stringify(other));
  const first = merge();
  assert.equal(first.status, 1, first.stderr);
  assert.match(first.stderr, /quote is not in chat\.ts/);
  const attempts = path.join(passesDir, 'attempts.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(attempts, 'utf8')), {
    [path.basename(file)]: 1,
  });
  const second = merge();
  assert.equal(second.status, 0, second.stderr);
  assert.match(
    second.stdout,
    /merged 0, failed 0, refused twice 1, from an earlier run 0\n/
  );
  assert.ok(!fs.existsSync(file) && !fs.existsSync(attempts));
  const report = fs.readFileSync(reportFile, 'utf8');
  assert.ok(!report.includes('<!-- model:'));
  assert.match(report, /refused twice and left out: .*\.json/);
});

test('merge names an answer that it removed while another file still failed', () => {
  const { file, body } = freshPass();
  const gone = { ...body, touchpointId: 'gone.ts#generateText:1' };
  fs.writeFileSync(file, 'not JSON');
  assert.equal(merge().status, 1);
  fs.writeFileSync(path.join(passesDir, 'gone.json'), JSON.stringify(gone));
  fs.writeFileSync(path.join(passesDir, 'other.json'), 'not JSON');
  assert.equal(merge().status, 1);
  assert.ok(!fs.existsSync(file));
  const last = merge();
  assert.equal(last.status, 0, last.stderr);
  const report = fs.readFileSync(reportFile, 'utf8');
  const [, refused] = /refused twice and left out: (.*)/.exec(report) ?? [];
  assert.ok(refused?.includes(path.basename(file)), refused);
  assert.ok(refused.includes('`other.json`'), refused);
  assert.match(report, /left from an earlier run, .*: `gone\.json`/);
  assert.deepEqual(
    fs.readdirSync(passesDir).filter((n) => n.endsWith('.json')),
    []
  );
});

test('merge removes a pass of an earlier run and does not call it refused', () => {
  const { file, body } = freshPass();
  fs.writeFileSync(file, JSON.stringify(body));
  const gone = path.join(passesDir, 'gone.json');
  fs.writeFileSync(
    gone,
    JSON.stringify({ ...body, touchpointId: 'gone.ts#generateText:1' })
  );
  const r = merge();
  assert.equal(r.status, 0, r.stderr);
  assert.match(
    r.stdout,
    /merged 1, failed 0, refused twice 0, from an earlier run 1\n/
  );
  assert.ok(!fs.existsSync(gone));
  const report = fs.readFileSync(reportFile, 'utf8');
  assert.match(report, /left from an earlier run, .*: `gone\.json`/);
  assert.ok(!report.includes('refused twice'));
});

for (const [name, cls, message] of [
  ['merge in script-only mode', 'small', /full mode only/],
  ['merge with no pass files', 'large', /no pass files/],
]) {
  test(`${name} exits 2`, () => {
    fs.rmSync(passesDir, { recursive: true, force: true });
    assert.equal(run('run', '--root', target, '--now', NOW).status, 0);
    const r = merge(cls);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
  });
}

test('merge with an attempts.json that is a folder exits 2', () => {
  const { file, body } = freshPass();
  fs.writeFileSync(file, JSON.stringify(body));
  const attempts = path.join(passesDir, 'attempts.json');
  fs.mkdirSync(attempts);
  const r = merge();
  fs.rmSync(attempts, { recursive: true });
  assert.equal(r.status, 2, r.stderr);
  assert.match(
    r.stderr,
    /^merge: .*attempts\.json is not a plain file \(a link or a folder, for example\)/m
  );
});

// E3b2.3: `pass-wrap` turns a model's raw answer into a pass file.
test('pass-wrap wraps <slug>.answer.txt so merge accepts it', () => {
  const { file } = freshPass();
  const answer = file.replace(/\.json$/, '.answer.txt');
  fs.writeFileSync(answer, '{"verdict": "unsure"}\n');
  const r = run('pass-wrap', ID, '--root', target, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `pass: ${file}`);
  assert.equal(merge().status, 0);
  assert.match(
    fs.readFileSync(reportFile, 'utf8'),
    /\*\*unsure\*\*<!-- \/model -->$/m
  );
});

test('run and merge write the names of the project into the report', () => {
  const dir = repo({
    'web/package.json': '{"name":"web","scripts":{"test":"jest tests/"}}',
    'web/src/chat.ts': fs.readFileSync(path.join(target, 'chat.ts'), 'utf8'),
  });
  const id = `web/src/${ID}`;
  const full = ['--root', dir, '--model-class', 'large'];
  assert.equal(run('run', ...full, '--now', NOW).status, 0);
  const out = path.join(dir, '.tls/output/eval-harness/2026-12-14');
  const recipes = () => {
    const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
    // `merge` adds a section of its own further down.
    const [text] = report.split('\n## Where AI is used\n');
    return text.slice(text.indexOf('## How to build each one'));
  };
  const first = recipes();
  assert.match(first, /working-directory: "web"/);
  assert.match(first, /`npm test` runs only the tests in `tests\/`/);
  const prompt = run('pass-prompt', id, ...full).stdout.trim();
  const answer = prompt
    .replace(/^prompt: /, '')
    .replace(/\.prompt\.txt$/, '.answer.txt');
  fs.writeFileSync(answer, '{"verdict": "unsure"}\n');
  assert.equal(run('pass-wrap', id, ...full).status, 0);
  fs.rmSync(path.join(out, 'report.md'));
  const r = run('merge', ...full);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(recipes(), first);
});

// Every command that writes under .tls/ makes the ignore file when it is gone.
test('pass-prompt and pass-wrap put back a missing .tls/.gitignore', () => {
  const { file } = freshPass();
  const ignore = path.join(target, '.tls', '.gitignore');
  fs.rmSync(ignore);
  run('pass-prompt', ID, '--root', target, '--model-class', 'large');
  assert.equal(fs.readFileSync(ignore, 'utf8'), '*\n', 'pass-prompt');
  fs.rmSync(ignore);
  fs.writeFileSync(
    file.replace(/\.json$/, '.answer.txt'),
    '{"verdict": "unsure"}\n'
  );
  run('pass-wrap', ID, '--root', target, '--model-class', 'large');
  assert.equal(fs.readFileSync(ignore, 'utf8'), '*\n', 'pass-wrap');
});

test('pass-prompt replaces a link at its file instead of writing through it', () => {
  freshPass();
  const prompt = fs
    .readdirSync(passesDir)
    .find((n) => n.endsWith('.prompt.txt'));
  const file = path.join(passesDir, prompt);
  const victim = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'eh-victim-')),
    'victim.txt'
  );
  fs.writeFileSync(victim, 'keep me');
  fs.rmSync(file);
  fs.symlinkSync(victim, file);
  const r = run('pass-prompt', ID, '--root', target, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'keep me');
  assert.equal(fs.lstatSync(file).isSymbolicLink(), false);
  fs.rmSync(path.dirname(victim), { recursive: true, force: true });
});

// The victim folder holds a pass, an answer and an attempts file with text of
// its own, and is closed: any read through the link fails with
// EACCES (or would show that text), so only the folder check passes this test.
const SECRET = 'SECRET-IN-VICTIM';
for (const command of ['merge', 'pass-prompt', 'pass-wrap']) {
  test(`${command} reads and deletes nothing through a linked passes folder (exit 2)`, () => {
    freshPass();
    const victim = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-victim-'));
    const slug = fs
      .readdirSync(passesDir)
      .find((n) => n.endsWith('.prompt.txt'))
      .replace(/\.prompt\.txt$/, '');
    const files = {
      'attempts.json': '{"v.json":1}',
      'v.json': SECRET,
      [`${slug}.answer.txt`]: SECRET,
    };
    for (const [name, text] of Object.entries(files))
      fs.writeFileSync(path.join(victim, name), text);
    fs.chmodSync(victim, 0o000);
    fs.rmSync(passesDir, { recursive: true });
    fs.symlinkSync(victim, passesDir);
    const args = command === 'merge' ? [] : [ID];
    const r = run(command, ...args, '--root', target, '--model-class', 'large');
    fs.rmSync(passesDir);
    fs.chmodSync(victim, 0o700);
    assert.equal(r.status, 2, r.stderr);
    assert.equal(
      r.stderr.split('\n')[1],
      `${command}: ${passesDir} is a link or a file, not a folder: remove or rename it, then try again`
    );
    assert.ok(!`${r.stdout}${r.stderr}`.includes(SECRET), 'victim text shown');
    assert.deepEqual(fs.readdirSync(victim).sort(), Object.keys(files).sort());
    fs.rmSync(victim, { recursive: true, force: true });
  });
}

// Files in passes/ are read only when they are plain files, and no message
// shows a file's text.
const notAFile = (file) =>
  `${file} is not a plain file (a link or a folder, for example): remove or rename it, then try again`;
/** A file outside the project holding a secret. */
function secretFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-secret-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'secret.txt'), SECRET);
  return path.join(dir, 'secret.txt');
}

test('pass-wrap copies nothing from an answer file that is a link (exit 2)', () => {
  const { file } = freshPass();
  const answer = file.replace(/\.json$/, '.answer.txt');
  fs.symlinkSync(secretFile(), answer);
  const r = run('pass-wrap', ID, '--root', target, '--model-class', 'large');
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr.split('\n')[1], `pass-wrap: ${notAFile(answer)}`);
  assert.ok(!fs.existsSync(file), 'a pass file was written');
  assert.ok(!`${r.stdout}${r.stderr}`.includes(SECRET), 'secret shown');
});

for (const [name, make] of [
  ['a link to a secret', (at) => fs.symlinkSync(secretFile(), at)],
  ['a dangling link', (at) => fs.symlinkSync('/nonexistent/zz', at)],
  ['a folder', (at) => fs.mkdirSync(at)],
]) {
  test(`merge with ${name} named like a pass file exits 2 with one plain line`, () => {
    freshPass();
    const odd = path.join(passesDir, 'aaa.json');
    make(odd);
    const r = merge();
    assert.equal(r.status, 2, r.stderr);
    assert.equal(r.stderr.split('\n')[1], `merge: ${notAFile(odd)}`);
    assert.ok(!`${r.stdout}${r.stderr}`.includes(SECRET), 'secret shown');
  });
}

test('merge names an attempts.json that is not JSON without showing its text', () => {
  const { file, body } = freshPass();
  fs.writeFileSync(file, JSON.stringify(body));
  const attempts = path.join(passesDir, 'attempts.json');
  fs.writeFileSync(attempts, SECRET);
  const r = merge();
  fs.rmSync(attempts);
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stderr.split('\n')[1], `merge: invalid ${attempts}: not JSON`);
  assert.ok(!`${r.stdout}${r.stderr}`.includes(SECRET), 'text shown');
});

test('merge names a pass file that is not JSON without showing its text', () => {
  const { file } = freshPass();
  fs.writeFileSync(file, SECRET);
  const r = merge();
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /: not JSON$/m);
  assert.ok(!`${r.stdout}${r.stderr}`.includes(SECRET), 'text shown');
});

test('pass-wrap without an answer file exits 2', () => {
  freshPass();
  const r = run('pass-wrap', ID, '--root', target, '--model-class', 'large');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /no answer file .*\.answer\.txt/);
});
