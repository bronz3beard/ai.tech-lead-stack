// LR2: the eval-harness CLI never reaches a network, a model or a child
// process. Three proofs, as for the control ladder: what it imports, Node's
// permission model, and a tripwire on every network and process API.
// The detectors hold module names such as '@ai-sdk/openai' and
// 'node:child_process' as data, so the walk checks the syntax tree (imports,
// calls, `process.env` reads), not the text.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const entry = path.join(repoRoot, 'packages/core/scripts/eval-harness.ts');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-offline-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
// The target repo, apart from the tripwire files and tsx's cache in `dir`.
const repo = path.join(dir, 'repo');
fs.mkdirSync(repo);
fs.writeFileSync(
  path.join(repo, 'chat.ts'),
  "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n"
);
/** Node arguments that run `inventory` on the temp repo, through tsx. */
const inventory = [
  ...['--import', 'tsx', entry, 'inventory', '--root', repo],
  ...['--model-class', 'small'],
];

/** Runs node from the repo root with only PATH, HOME and TMPDIR set. TMPDIR is
 * the test's own dir, so tsx's cache lands where the permission run may write. */
const node = (...args) =>
  spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: dir },
  });
/** The run succeeded and found the one touchpoint. */
const assertInventory = (r) => {
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^mode: script-only$/m);
  const ids = JSON.parse(r.stdout).touchpoints.map((t) => t.id);
  assert.deepEqual(ids, ['chat.ts#generateText:1']);
};

// node:util is the CLI's parseArgs; node:crypto hashes model-pass prompts.
const ALLOWED = new Set([
  ...['zod', 'typescript', 'yaml', 'dotenv'],
  ...['node:fs/promises', 'node:path', 'node:url', 'node:os', 'node:util'],
  'node:crypto',
]);
const CALLS = new Set([
  ...['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource'],
  ...['require', 'createRequire', 'getBuiltinModule'],
]);
/** The one environment variable the CLI may read (LR3). */
const ENV = new Set(['LOCAL_MODEL_CLASS']);

const nameOf = (callee) =>
  ts.isIdentifier(callee) ? callee.text : callee.name?.text;
const isProcessEnv = (node) =>
  ts.isPropertyAccessExpression(node) && node.getText() === 'process.env';

/** Module specifiers, forbidden calls and env reads from the syntax tree. */
function scan(file, code) {
  const specifiers = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [arg, ...more] = node.arguments;
        const literal = arg && ts.isStringLiteral(arg) && !more.length;
        assert.ok(literal, `${file}: computed import()`);
        specifiers.push(arg.text);
      }
      const name = nameOf(node.expression);
      assert.ok(!CALLS.has(name), `${file}: calls ${name}`);
    } else if (isProcessEnv(node.expression ?? {})) {
      const key = ts.isPropertyAccessExpression(node) ? node.name.text : '[]';
      assert.ok(ENV.has(key), `${file}: reads process.env.${key}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true));
  return specifiers;
}

const resolve = (base) =>
  [base, `${base}.ts`, `${base}.js`, path.join(base, 'index.ts')].find(
    (file) => fs.existsSync(file) && fs.statSync(file).isFile()
  );

test('the CLI imports nothing that can reach a network or a model', () => {
  const seen = new Set();
  const bare = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of scan(file, fs.readFileSync(file, 'utf8'))) {
      if (!spec.startsWith('.')) bare.add(spec);
      else {
        const next = resolve(path.resolve(path.dirname(file), spec));
        assert.ok(next, `${file}: ${spec} not found`);
        walk(next);
      }
    }
  };
  walk(entry);
  assert.ok(seen.size >= 17, `walked ${seen.size} files`);
  for (const spec of bare) assert.ok(ALLOWED.has(spec), `imports ${spec}`);
  for (const pkg of [...bare].filter((s) => !s.startsWith('node:'))) {
    const json = path.join(
      repoRoot,
      'packages/core/node_modules',
      pkg,
      'package.json'
    );
    const { dependencies = {} } = JSON.parse(fs.readFileSync(json, 'utf8'));
    assert.deepEqual(dependencies, {}, `${pkg} pulls in nothing`);
  }
});

test('the walk catches a computed import, a fetch and an env read', () => {
  const cases = [
    ['import(name);', /computed import/],
    ["await fetch('https://x');", /calls fetch/],
    ['globalThis.fetch(u);', /calls fetch/],
    ['new WebSocket(u);', /calls WebSocket/],
    ['const k = process.env.OPENAI_API_KEY;', /process\.env\.OPENAI_API_KEY/],
    ['const k = process.env[name];', /process\.env\.\[\]/],
  ];
  for (const [code, message] of cases) {
    assert.throws(() => scan('x.ts', code), message, code);
  }
  assert.deepEqual(scan('x.ts', "const m = '@ai-sdk/openai';"), []);
});

test('with the network denied by Node, the CLI still inventories', (t) => {
  if (!process.allowedNodeEnvironmentFlags.has('--allow-net')) {
    return t.skip('needs --allow-net (Node >= 25)');
  }
  const permission = ['--permission', '--allow-fs-read=*', '--allow-worker'];
  assertInventory(
    node(...permission, `--allow-fs-write=${dir}/*`, ...inventory)
  );
});

// Every network and process API exits 97. A Unix socket by path is local IPC
// (tsx's loader opens one to its own pipe), not a network, so it is let through.
const TRIPWIRE = `
import cp from 'node:child_process'; import dns from 'node:dns';
import http from 'node:http'; import https from 'node:https';
import net from 'node:net'; import { syncBuiltinESMExports } from 'node:module';
const trip = (name) => () => {
  process.stderr.write('TRIPWIRE:' + name + '\\n'); process.exit(97);
};
globalThis.fetch = trip('fetch');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof target === 'string' || typeof target?.path === 'string') {
    return connect.apply(this, args);
  }
  return trip('net.Socket.connect')();
};
dns.lookup = trip('dns.lookup'); dns.promises.lookup = trip('dns.promises.lookup');
http.request = trip('http.request'); https.request = trip('https.request');
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile',
  'execFileSync', 'fork']) cp[name] = trip('child_process.' + name);
syncBuiltinESMExports();
`;

test('a tripwire on every network and process API never fires', () => {
  const tripwire = path.join(dir, 'tripwire.mjs');
  fs.writeFileSync(tripwire, TRIPWIRE);
  const control = path.join(dir, 'control.mjs');
  fs.writeFileSync(control, "await fetch('https://example.com');\n");
  const fired = node('--import', tripwire, control);
  assert.equal(fired.status, 97, 'the tripwire fires on fetch');
  assert.match(fired.stderr, /TRIPWIRE:fetch/);
  const r = node('--import', tripwire, ...inventory);
  assert.doesNotMatch(r.stderr, /TRIPWIRE:/);
  assertInventory(r);
});

test('under the tripwire, run and summary also never fire', () => {
  const tripwire = path.join(dir, 'tripwire.mjs');
  fs.writeFileSync(tripwire, TRIPWIRE);
  for (const args of [
    ['run', '--root', repo, '--now', '2026-12-14T09:30:00Z'],
    ['summary', '--root', repo, '--max-bytes', '2000'],
  ]) {
    const cli = ['--import', 'tsx', entry, ...args, '--model-class', 'small'];
    const r = node('--import', tripwire, ...cli);
    assert.doesNotMatch(r.stderr, /TRIPWIRE:/);
    assert.equal(r.status, 0, r.stderr);
  }
});
