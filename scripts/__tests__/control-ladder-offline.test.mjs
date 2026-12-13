// LR2: the control-ladder CLI never reaches a network or a model. Three proofs:
// what it imports (here), Node's permission model and a tripwire on every
// network and process API. A local model is reached over HTTP, so this covers
// it too. Threat model: the import walk catches an accidental dependency (a
// helper that pulls in the AI SDK or a fetch); it is not a sandbox against
// deliberately hidden code. The runtime proofs are the enforcement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const entry = path.join(repoRoot, 'packages/core/scripts/control-ladder.ts');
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
