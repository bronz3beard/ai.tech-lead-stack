// LR2: the control-ladder CLI never reaches a network or a model. Three proofs:
// what it imports, Node's permission model, and a tripwire on every network
// and process API. A local model is reached over HTTP, so this covers it too.
// Threat model: the import walk catches an accidental dependency (a
// helper that pulls in the AI SDK or a fetch); it is not a sandbox against
// deliberately hidden code. The runtime proofs are the enforcement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const entry = path.join(repoRoot, 'packages/core/scripts/control-ladder.ts');
const ladder = path.join(repoRoot, '.ai/control-ladder.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ladder-offline-'));
/** Node arguments that run `validate` on the seed against itself, through tsx. */
const validate = [
  ...['--import', 'tsx', entry],
  ...['validate', '--file', ladder, '--base-file', ladder],
];

/** Runs node from the repo root with only PATH, HOME and TMPDIR set. TMPDIR is
 * the test's own dir, so tsx's cache lands where the permission run may write. */
const node = (...args) =>
  spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: dir },
  });

// node:child_process only in git-baseline.ts, checked below.
const ALLOWED = new Set([
  'zod',
  'node:fs/promises',
  'node:path',
  'node:url',
  'node:util',
  'node:child_process',
  'node:readline/promises',
]);
const FORBIDDEN = [
  'fetch(',
  'WebSocket',
  'XMLHttpRequest',
  'node:http',
  'node:net',
  'node:dns',
  "from 'ai'",
  '@ai-sdk/',
  'process.env',
  'require(',
  'createRequire',
  'getBuiltinModule',
];

/** Module specifiers from the syntax tree, so comments cannot hide one. */
function specifiersOf(file, code) {
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) found.push(node.moduleSpecifier.text);
    } else if (ts.isExternalModuleReference(node)) {
      found.push(node.expression.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const [arg, ...more] = node.arguments;
      const literal = arg && ts.isStringLiteral(arg) && !more.length;
      assert.ok(literal, `${file}: computed import()`);
      found.push(arg.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true));
  return found;
}

const resolve = (base) =>
  [base, `${base}.ts`, path.join(base, 'index.ts')].find(
    (file) => fs.existsSync(file) && fs.statSync(file).isFile()
  );

test('the CLI imports nothing that can reach a network or a model', () => {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = fs.readFileSync(file, 'utf8');
    for (const word of FORBIDDEN) assert.ok(!code.includes(word), word);
    for (const spec of specifiersOf(file, code)) {
      if (spec.startsWith('.')) {
        const next = resolve(path.resolve(path.dirname(file), spec));
        assert.ok(next, `${file}: ${spec} not found`);
        walk(next);
      } else {
        assert.ok(ALLOWED.has(spec), `${file} imports ${spec}`);
        if (spec === 'node:child_process') {
          assert.equal(path.basename(file), 'git-baseline.ts');
        }
      }
    }
  };
  walk(entry);
  assert.ok(seen.size >= 6, `walked ${seen.size} files`);
});

test('with the network denied by Node, the CLI still validates', (t) => {
  if (!process.allowedNodeEnvironmentFlags.has('--allow-net')) {
    return t.skip('needs --allow-net (Node >= 25)');
  }
  const permission = ['--permission', '--allow-fs-read=*', '--allow-worker'];
  const r = node(...permission, `--allow-fs-write=${dir}/*`, ...validate);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /control ladder valid: 7 rungs/);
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
  const r = node('--import', tripwire, ...validate);
  assert.doesNotMatch(r.stderr, /TRIPWIRE:/);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /control ladder valid: 7 rungs/);
  // A missing --file: a read before the terminal check would exit 2.
  const none = path.join(dir, 'missing.json');
  const act = ['--import', 'tsx', entry, 'activate', 'CL-TYPE', '--file', none];
  const refused = node('--import', tripwire, ...act);
  assert.doesNotMatch(refused.stderr, /TRIPWIRE:/);
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /needs a terminal you opened yourself/);
});
