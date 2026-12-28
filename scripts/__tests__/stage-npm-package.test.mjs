import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PUBLISHED_NAME,
  SHIPPED_SCRIPTS,
  bareImports,
  buildManifest,
} from '../stage-npm-package.mjs';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const STAGE_SCRIPT = path.join(REPO_ROOT, 'scripts/stage-npm-package.mjs');
const BUILT_BUNDLE = path.join(REPO_ROOT, 'packages/core/dist/mcp-server.mjs');

const BUNDLE = [
  'import { Server } from "@modelcontextprotocol/sdk/server/index.js";',
  'import matter from "gray-matter";',
  'import * as fs from "fs";',
  'import { readFile } from "node:fs/promises";',
  'import { thing } from "./local.js";',
  'const lazy = await import("zod");',
  'import "dotenv/config";',
].join('\n');

const CORE_PACKAGE = {
  name: 'tech-lead-stack',
  version: '1.2.3',
  description: 'MCP server',
  license: 'MIT',
  repository: {
    type: 'git',
    url: 'git+https://github.com/bronz3beard/ai.tech-lead-stack.git',
  },
  dependencies: {
    '@modelcontextprotocol/sdk': '^1.30.1',
    'gray-matter': '^4.0.3',
    octokit: '^5.0.5',
  },
};

describe('bareImports', () => {
  it('returns package names, reducing scoped and deep imports to the package', () => {
    assert.deepStrictEqual([...bareImports(BUNDLE)].sort(), [
      '@modelcontextprotocol/sdk',
      'dotenv',
      'gray-matter',
      'zod',
    ]);
  });

  it('ignores the words from and import inside string literals', () => {
    const source = [
      'const from = required(values, "from");',
      'const to = required(values, "to");',
      "const kind = pick('import', 'export');",
    ].join('\n');

    assert.deepStrictEqual([...bareImports(source)], []);
  });

  it('ignores text that only looks like an import, such as a message', () => {
    const source = [
      'const title = `slash commands from "${prompts.name}"`;',
      'const hint = `Run it from "My Project" first`;',
    ].join('\n');

    assert.deepStrictEqual([...bareImports(source)], []);
  });
});

describe('staging the built bundle', () => {
  it('stages the real MCP bundle with only declared dependencies', () => {
    assert.ok(
      fs.existsSync(BUILT_BUNDLE),
      `${BUILT_BUNDLE} is missing. Run: pnpm run mcp:build`
    );
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-'));
    try {
      const result = spawnSync(process.execPath, [STAGE_SCRIPT, out], {
        encoding: 'utf8',
      });
      assert.strictEqual(result.status, 0, result.stderr);

      const manifest = JSON.parse(
        fs.readFileSync(path.join(out, 'package.json'), 'utf8')
      );
      const declared = JSON.parse(
        fs.readFileSync(
          path.join(REPO_ROOT, 'packages/core/package.json'),
          'utf8'
        )
      ).dependencies;
      for (const name of Object.keys(manifest.dependencies)) {
        assert.ok(declared[name], `${name} is not declared by packages/core`);
      }
      // knowledge-items needs Node 26, so the published package does too.
      assert.deepStrictEqual(manifest.engines, { node: '>=26' });
      // From the npm registry (a version range, not a git or file source):
      // installing needs no git. The range is the one packages/core declares.
      const ki = manifest.dependencies['knowledge-items'];
      assert.strictEqual(ki, declared['knowledge-items']);
      assert.match(ki, /^\^\d+\.\d+\.\d+$/);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });

  it('ships the scripts of the skills, and they run from the package alone', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-'));
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-cwd-'));
    try {
      const node = (args) =>
        spawnSync(process.execPath, args, { encoding: 'utf8', cwd: empty });
      assert.strictEqual(node([STAGE_SCRIPT, out]).status, 0);
      const scripts = path.join(out, 'scripts');
      const forecast = path.join(scripts, 'delivery-forecast.mjs');
      assert.ok(
        fs.existsSync(forecast),
        'staged package has no scripts/delivery-forecast.mjs'
      );
      for (const entry of SHIPPED_SCRIPTS)
        assert.ok(fs.existsSync(path.join(scripts, entry)), entry);
      const { files } = JSON.parse(
        fs.readFileSync(path.join(out, 'package.json'), 'utf8')
      );
      assert.ok(files.includes('scripts'), `files: ${files}`);

      // Every local import of a shipped script is shipped too.
      const shipped = fs
        .readdirSync(scripts, { recursive: true })
        .filter((name) => name.endsWith('.mjs'));
      assert.ok(!shipped.includes('stage-npm-package.mjs'), `${shipped}`);
      for (const name of shipped) {
        const file = path.join(scripts, name);
        const source = fs.readFileSync(file, 'utf8');
        for (const [, local] of source.matchAll(/from '(\.[^']+)'/g))
          assert.ok(
            fs.existsSync(path.resolve(path.dirname(file), local)),
            `${name} imports ${local}, which is not shipped`
          );
      }

      const run = node([
        forecast,
        '--weekly',
        '5,5,5,5,5',
        '--scope',
        'a:5-5',
        '--start',
        '2026-12-21',
      ]);
      assert.strictEqual(run.status, 0, run.stderr);
      assert.match(run.stdout, /^\| a \| 2026-12-28 \(1 week\) \|/m);
      const story = node([path.join(scripts, 'check-story.mjs'), '--help']);
      assert.doesNotMatch(story.stderr, /ERR_MODULE_NOT_FOUND|ENOENT/);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });

  it('ships the eval-harness program, which writes a report from the package alone', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-'));
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-go-'));
    try {
      const node = (args) =>
        spawnSync(process.execPath, args, { encoding: 'utf8', cwd: project });
      const staged = node([STAGE_SCRIPT, out]);
      assert.strictEqual(staged.status, 0, staged.stderr);
      const program = path.join(out, 'dist/eval-harness.mjs');
      // TypeScript is inside the file, so its licence notice must be too.
      assert.match(
        fs.readFileSync(program, 'utf8'),
        /Copyright \(c\) Microsoft Corporation/
      );
      // Its licence and notices ship beside it, as the typescript package has them.
      const { dependencies, files } = JSON.parse(
        fs.readFileSync(path.join(out, 'package.json'), 'utf8')
      );
      assert.ok(files.includes('third-party'), `files: ${files}`);
      for (const file of ['LICENSE.txt', 'ThirdPartyNoticeText.txt'])
        assert.strictEqual(
          fs.readFileSync(
            path.join(out, 'third-party/typescript', file),
            'utf8'
          ),
          fs.readFileSync(
            path.join(REPO_ROOT, 'packages/core/node_modules/typescript', file),
            'utf8'
          )
        );
      assert.ok(!dependencies.typescript, 'typescript would be downloaded');
      // What `npm install` would put next to the package.
      fs.mkdirSync(path.join(out, 'node_modules'));
      for (const name of ['zod', 'yaml', 'dotenv']) {
        assert.ok(dependencies[name], `${name} is not a dependency`);
        fs.symlinkSync(
          path.join(REPO_ROOT, 'packages/core/node_modules', name),
          path.join(out, 'node_modules', name)
        );
      }

      fs.writeFileSync(path.join(project, 'go.mod'), 'module example.com/a\n');
      fs.writeFileSync(
        path.join(project, 'chat.go'),
        'package main\n\nimport "github.com/openai/openai-go"\n\nfunc ask(client openai.Client) {\n\tclient.Chat.Completions.New(nil, openai.ChatCompletionNewParams{})\n}\n'
      );
      const run = node([program, 'run', '--model-class', 'small']);
      assert.strictEqual(run.status, 0, run.stderr);
      const report = run.stdout.match(/^report: (.+)$/m)?.[1];
      assert.match(fs.readFileSync(report, 'utf8'), /chat\.go/);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
      fs.rmSync(project, { recursive: true, force: true });
    }
  });
});

describe('staging with a missing build', () => {
  it('says how to build the missing file and leaves the output folder alone', () => {
    // A copy of the repository's layout that holds only what is checked first.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-npm-root-'));
    const out = path.join(root, 'out');
    const put = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    try {
      for (const file of [
        'scripts/stage-npm-package.mjs',
        'scripts/lib/is-main.mjs',
      ])
        put(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'));
      put('packages/core/package.json', JSON.stringify(CORE_PACKAGE));
      put('packages/core/dist/mcp-server.mjs', '');
      put('out/keep.txt', 'an earlier package');
      const run = spawnSync(
        process.execPath,
        [path.join(root, 'scripts/stage-npm-package.mjs'), out],
        { encoding: 'utf8' }
      );
      assert.strictEqual(run.status, 1);
      assert.match(
        run.stderr,
        /dist\/eval-harness\.mjs is missing\. Run: pnpm run mcp:build$/m
      );
      assert.deepStrictEqual(fs.readdirSync(out), ['keep.txt']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('buildManifest', () => {
  const manifest = buildManifest({
    corePackage: CORE_PACKAGE,
    runtimeDependencies: new Set(['gray-matter', '@modelcontextprotocol/sdk']),
  });

  it('publishes under the public name with a CLI that starts the MCP server', () => {
    assert.strictEqual(manifest.name, PUBLISHED_NAME);
    assert.deepStrictEqual(manifest.bin, {
      [PUBLISHED_NAME]: 'dist/mcp-server.mjs',
    });
    assert.strictEqual(manifest.version, '1.2.3');
  });

  it('carries the licence and repository needed for provenance', () => {
    assert.strictEqual(manifest.license, 'MIT');
    assert.deepStrictEqual(manifest.repository, CORE_PACKAGE.repository);
  });

  it('depends only on what the bundle uses, at the workspace versions', () => {
    assert.deepStrictEqual(manifest.dependencies, {
      '@modelcontextprotocol/sdk': '^1.30.1',
      'gray-matter': '^4.0.3',
    });
  });

  it('fails when the bundle needs a package packages/core does not declare', () => {
    assert.throws(
      () =>
        buildManifest({
          corePackage: CORE_PACKAGE,
          runtimeDependencies: new Set(['left-pad']),
        }),
      /needs "left-pad"/
    );
  });
});
