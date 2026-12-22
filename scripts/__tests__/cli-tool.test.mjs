import { describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM_TOOLS } from '../../packages/core/src/install/rtk-run.mjs';
import { SHIPPED_SCRIPTS } from '../stage-npm-package.mjs';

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

  it('names the tools when the name is missing or not shipped', () => {
    for (const args of [['tool'], ['tool', 'visual-verifier']]) {
      const run = cli(args);
      assert.deepStrictEqual([run.status, run.stdout], [2, '']);
      assert.match(
        run.stderr,
        /^Give one of these tools: ai-impact-baseline, check-slice, check-story, delivery-forecast, slice-baseline\.$/m
      );
    }
  });

  it('lists only scripts that the package ships, and tells the help about it', () => {
    for (const file of Object.values(NPM_TOOLS)) {
      assert.ok(SHIPPED_SCRIPTS.includes(file), `${file} is not staged`);
      assert.ok(fs.existsSync(path.join(root, 'scripts', file)), file);
    }
    assert.match(cli(['help']).stdout, /^ {2}tool <name> {2,}Run a script/m);
  });
});
