// LR2: the eval-harness CLI never reaches a network, a model or a child
// process. Three proofs, as for the control ladder: what it imports, Node's
// permission model, and a tripwire on every network and process API.
// The detectors hold module names such as '@ai-sdk/openai' and
// 'node:child_process' as data, so the walk checks the syntax tree (imports,
// calls, `process.env` reads), not the text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const entry = path.join(repoRoot, 'packages/core/scripts/eval-harness.ts');

// node:util is the CLI's parseArgs.
const ALLOWED = new Set([
  ...['zod', 'typescript', 'yaml', 'dotenv'],
  ...['node:fs/promises', 'node:path', 'node:url', 'node:os', 'node:util'],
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
  [base, `${base}.ts`, path.join(base, 'index.ts')].find(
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
