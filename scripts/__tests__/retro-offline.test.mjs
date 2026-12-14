// LR2 proof (retro report §8A): the digest calls no model and no network. Three ways, as in the P0 plan.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(SCRIPTS, 'retro-digest.mjs');
const FIXTURE = path.join(SCRIPTS, '__tests__', 'fixtures', 'retro', 'loop-run-a');
const ALLOWED = new Set(['node:fs', 'node:fs/promises', 'node:path', 'node:url', 'node:os', 'node:util', 'node:child_process', 'dotenv']);
// R6d: the TypeScript validator and gate, run through the stack's own tsx.
const CORE = path.resolve(SCRIPTS, '..', 'packages', 'core');
const VALIDATE = path.join(CORE, 'scripts', 'retro-validate.ts');
const TS_ENTRIES = [VALIDATE, path.join(CORE, 'scripts', 'retro-gate.ts')];
const TS_ALLOWED = new Set(['zod', 'node:fs', 'node:fs/promises', 'node:path', 'node:readline/promises', 'node:process', 'node:child_process', 'node:util']);
const TSX = import.meta.resolve('tsx');
const RETRO_FIXTURES = path.join(SCRIPTS, '__tests__', 'fixtures', 'retro');
// Static guard against accidental network or code loading; the runtime checks below are the enforcement.
const FORBIDDEN = /\bfetch\s*\(|WebSocket|XMLHttpRequest|node:https?|node:net|node:dns|createRequire|\brequire\s*\(|getBuiltinModule|process\.binding|\beval\s*\(|new\s+Function/;

/** Module specifiers via the TypeScript parser (no regex: comments and strings cannot hide one). */
function imports(src, kind = ts.ScriptKind.JS) {
  const found = { specs: [], computed: 0 };
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) found.specs.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      if (node.arguments.length === 1 && ts.isStringLiteralLike(arg)) found.specs.push(arg.text);
      else found.computed += 1; // the walk cannot know the target
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('m.mjs', src, ts.ScriptTarget.Latest, false, kind));
  return found;
}
const spawn = (args, options) => new Promise((resolve) => execFile(process.execPath, args, options,
  (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
const bareEnv = async () => ({ PATH: process.env.PATH, HOME: await mkdtemp(path.join(os.tmpdir(), 'retro-off-')) });
/**
 * Writes a preload into `dir` that exits 97 on a socket connect, a DNS lookup or fetch; returns its path.
 * The one connect let through is tsx's loader reporting to a parent tsx CLI over a local pipe
 * (`<tmp>/tsx-<uid>/<pid>.pipe`), so the TypeScript entry points can run through tsx.
 */
async function tripwire(dir) {
  const trip = path.join(dir, 'tripwire.mjs');
  await writeFile(trip, `import net from 'node:net'; import dns from 'node:dns';
    const stop = (n) => () => { process.stderr.write('TRIPWIRE:' + n); process.exit(97); };
    const connect = net.Socket.prototype.connect;
    const tsxPipe = (a) => /[/\\\\]tsx-\\d+[/\\\\]\\d+\\.pipe$/.test((Array.isArray(a[0]) ? a[0][0] : a[0])?.path ?? '');
    net.Socket.prototype.connect = function (...a) { return tsxPipe(a) ? connect.apply(this, a) : stop('connect')(); };
    dns.lookup = stop('dns'); globalThis.fetch = stop('fetch');\n`);
  return trip;
}

describe('retro digest is offline (LR2)', () => {
  it('the import scan is a parser: comments, strings and compound import() cannot hide a module', () => {
    assert.deepStrictEqual(imports("import /* a */ './x.mjs';\nimport { y } from // b\n 'node:https';").specs, ['./x.mjs', 'node:https']);
    assert.deepStrictEqual(imports('const x = "x//"; import \'node:https\';').specs, ['node:https']);
    assert.deepStrictEqual(imports("export * from './y.mjs'; await import ( './z.mjs' );"), { specs: ['./y.mjs', './z.mjs'], computed: 0 });
    assert.strictEqual(imports("import /* c */ (name); import('node:' + 'https');").computed, 2);
  });
  it('the forbidden-API scan catches spaced calls and other ways to load code', () => {
    for (const src of ['fetch (url)', "process.getBuiltinModule('node:' + 'https')", 'eval(s)', 'new Function(s)', "process.binding('tcp_wrap')"]) {
      assert.ok(FORBIDDEN.test(src), src);
    }
  });
  it('imports only node builtins and dotenv; child_process only in the plan adapter; no network API', async () => {
    const seen = new Set();
    const walk = async (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = await readFile(file, 'utf8');
      assert.ok(!FORBIDDEN.test(src), `${path.relative(SCRIPTS, file)} mentions a network API`);
      const { specs, computed } = imports(src);
      assert.strictEqual(computed, 0, `${path.relative(SCRIPTS, file)} has a computed import()`);
      for (const spec of specs) {
        if (spec.startsWith('.')) { await walk(path.resolve(path.dirname(file), spec)); continue; }
        assert.ok(ALLOWED.has(spec), `${path.relative(SCRIPTS, file)} imports ${spec}`);
        if (spec === 'node:child_process') assert.match(file, /adapters[/\\]plan\.mjs$/);
      }
    };
    await walk(ENTRY);
    for (const f of await readdir(path.join(SCRIPTS, 'retro'), { recursive: true })) {
      if (f.endsWith('.mjs')) await walk(path.join(SCRIPTS, 'retro', f));
    }
  });
  it('runs with the network denied by Node itself (Node >= 25)', async (t) => {
    if (!process.allowedNodeEnvironmentFlags.has('--allow-net')) return t.skip('needs --allow-net (Node >= 25)');
    const r = await spawn(['--permission', '--allow-fs-read=*', ENTRY, '--kind', 'loop-out', '--run', FIXTURE], { env: await bareEnv() });
    assert.strictEqual(r.code, 0, r.stderr);
    assert.strictEqual(JSON.parse(r.stdout).runId, 'fixture-loop-a');
  });
  it('runs with a tripwire on every network entry point (any Node), and the tripwire does fire on fetch', async () => {
    const env = await bareEnv();
    const trip = await tripwire(env.HOME);
    const r = await spawn(['--import', trip, ENTRY, '--kind', 'loop-out', '--run', FIXTURE], { env });
    assert.strictEqual(r.code, 0, r.stderr);
    assert.ok(!r.stderr.includes('TRIPWIRE'));
    const control = await spawn(['--import', trip, '-e', 'fetch("http://127.0.0.1:9")'], { env });
    assert.strictEqual(control.code, 97);
    const tcp = await spawn(['--import', trip, '-e', 'require("node:net").connect(9, "127.0.0.1")'], { env });
    assert.strictEqual(tcp.code, 97, 'a TCP connect still trips; only the tsx pipe is let through');
  });
});

describe('retro validator and gate are offline (LR2, R6d)', () => {
  it('import only zod and node builtins; child_process only in ignored-path.ts; no network API', async () => {
    const seen = new Set();
    const walk = async (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = await readFile(file, 'utf8');
      const rel = path.relative(CORE, file);
      assert.ok(!FORBIDDEN.test(src), `${rel} mentions a network API`);
      const { specs, computed } = imports(src, ts.ScriptKind.TS);
      assert.strictEqual(computed, 0, `${rel} has a computed import()`);
      for (const spec of specs) {
        if (spec.startsWith('.')) { await walk(path.resolve(path.dirname(file), `${spec}.ts`)); continue; }
        assert.ok(TS_ALLOWED.has(spec), `${rel} imports ${spec}`);
        if (spec === 'node:child_process') assert.match(file, /retro[/\\]ignored-path\.ts$/);
      }
    };
    for (const entry of TS_ENTRIES) await walk(entry);
    assert.ok([...seen].some((f) => f.endsWith('ignored-path.ts')), 'the walk reached ignored-path.ts');
  });
  const CASES = [
    ['pass', ['pass', '.dev-team/retro/proposals/pass.json'], /^pass valid: gate-friction, 1 items/],
    ['assemble', ['assemble', '.dev-team/retro/digest.json', '-o', '.dev-team/retro/proposals/out.json'], /^proposals: 5 items \(1 dropped\)/],
  ];
  for (const [name, args, out] of CASES) {
    it(`retro-validate.ts ${name} runs under the tripwire with no repo (via tsx)`, async () => {
      const env = await bareEnv();
      const trip = await tripwire(env.HOME);
      const cwd = await mkdtemp(path.join(os.tmpdir(), 'retro-off-run-'));
      await mkdir(path.join(cwd, '.dev-team', 'retro', 'proposals'), { recursive: true });
      await copyFile(path.join(RETRO_FIXTURES, 'passes', 'gate-friction.json'), path.join(cwd, '.dev-team/retro/proposals/pass.json'));
      await copyFile(path.join(RETRO_FIXTURES, 'digests', 'script-only.json'), path.join(cwd, '.dev-team/retro/digest.json'));
      const r = await spawn(['--import', trip, '--import', TSX, VALIDATE, ...args], { env, cwd });
      assert.strictEqual(r.code, 0, r.stderr);
      assert.match(r.stdout, out);
      assert.ok(!r.stderr.includes('TRIPWIRE'));
    });
  }
});
