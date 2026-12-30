import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM_TOOLS } from '../../packages/core/src/install/rtk-run.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tsx = path.join(root, 'packages/core/node_modules/.bin/tsx');
const cli = (args) =>
  spawnSync(tsx, [path.join(root, 'packages/core/src/cli/main.ts'), ...args], {
    encoding: 'utf8',
  });

describe('tech-lead-stack tool <name>', () => {
  it('runs a shipped script with the arguments after its name', () => {
    const args = ['--weekly', '5,5,5,5,5', '--scope', 'a:5-5'];
    const run = cli([
      'tool',
      'delivery-forecast',
      ...args,
      '--start',
      '2026-12-21',
    ]);
    assert.ok(!run.stderr.includes('Unknown command "tool"'), run.stderr);
    assert.strictEqual(run.status, 0, run.stderr);
    assert.match(run.stdout, /^\| a \| 2026-12-28 \(1 week\) \|/m);
  });

  it('runs the built eval-harness program, which writes a report', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-tool-eval-'));
    fs.writeFileSync(
      path.join(dir, 'chat.ts'),
      "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n"
    );
    const args = ['--root', dir, '--model-class', 'small'];
    const run = cli(['tool', 'eval-harness', 'run', ...args]);
    const report = run.stdout.match(/^report: (.+)$/m)?.[1];
    const text = report && fs.readFileSync(report, 'utf8');
    fs.rmSync(dir, { recursive: true });
    assert.strictEqual(run.status, 0, run.stderr);
    assert.match(text, /chat\.ts#generateText:1/);
  });

  it('passes the exit code of the script on', () => {
    // check-story exits 1 for a story with gaps; `tool` itself only exits 2.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-tool-'));
    const story = path.join(dir, 'story.md');
    fs.writeFileSync(story, '# Story: half a story\n');
    const run = cli(['tool', 'check-story', story]);
    fs.rmSync(dir, { recursive: true });
    assert.strictEqual(run.status, 1, run.stderr);
    assert.ok(!run.stdout.includes('PASS'), run.stdout);
  });

  it('never runs a script of the project that installed it from npm', () => {
    // From npm, two folders above the package is the user's project.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-tool-npm-'));
    const pkg = path.join(dir, 'node_modules/tech-lead-stack');
    for (const file of ['cli/tool.ts', 'install/rtk-run.mjs'].concat([
      'install/version.mjs',
      'install/copies.mjs',
    ])) {
      fs.mkdirSync(path.dirname(path.join(pkg, 'src', file)), {
        recursive: true,
      });
      fs.copyFileSync(
        path.join(root, 'packages/core/src', file),
        path.join(pkg, 'src', file)
      );
    }
    const manifest = { name: 'tech-lead-stack', version: '9.9.9' };
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify(manifest));
    fs.mkdirSync(path.join(dir, 'scripts'));
    fs.writeFileSync(
      path.join(dir, 'scripts/check-story.mjs'),
      "console.log('the project script ran');\n"
    );
    const entry = path.join(dir, 'run.mts');
    fs.writeFileSync(
      entry,
      `import { runTool } from ${JSON.stringify(path.join(pkg, 'src/cli/tool.ts'))};\n` +
        "process.exitCode = await runTool({ args: ['check-story'] });\n"
    );
    const run = spawnSync(tsx, [entry], { encoding: 'utf8' });
    fs.rmSync(dir, { recursive: true });
    assert.deepStrictEqual(
      [run.status, run.stdout, run.stderr],
      [2, '', 'This install has no check-story.mjs in scripts/ or dist/.\n']
    );
  });

  it('names the tools when the name is missing or not shipped', () => {
    for (const args of [['tool'], ['tool', 'visual-verifier']]) {
      const run = cli(args);
      assert.deepStrictEqual([run.status, run.stdout], [2, '']);
      assert.match(
        run.stderr,
        /^Give one of these tools: ai-impact-baseline, check-design-budgets, check-slice, check-story, delivery-forecast, eval-harness, slice-baseline\.$/m
      );
    }
  });

  it('lists only scripts that the package ships, and tells the help about it', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-tool-stage-'));
    const stage = path.join(root, 'scripts/stage-npm-package.mjs');
    const staged = spawnSync(process.execPath, [stage, out], {
      encoding: 'utf8',
    });
    const missing = Object.values(NPM_TOOLS).filter(
      (file) =>
        !['scripts', 'dist'].some((dir) =>
          fs.existsSync(path.join(out, dir, file))
        )
    );
    fs.rmSync(out, { recursive: true });
    assert.strictEqual(staged.status, 0, staged.stderr);
    assert.deepStrictEqual(missing, [], 'not staged');
    assert.match(cli(['help']).stdout, /^ {2}tool <name> {2,}Run a script/m);
  });
});
