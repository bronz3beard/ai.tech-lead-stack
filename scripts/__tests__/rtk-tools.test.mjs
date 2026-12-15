// Every `rtk.tools` command must point at files that exist once rtk-run.sh
// rewrites its stack-relative paths (the replace in scripts/rtk-run.sh).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tools = JSON.parse(
  fs.readFileSync(path.join(root, 'package.json'), 'utf8')
).rtk.tools;
const STACK_PATH = /(^|\s)(\.ai\/|\.agents\/|\.?scripts\/|templates\/)(\S*)/g;

test('rtk.tools commands name files that exist in the stack', () => {
  for (const [name, cmd] of Object.entries(tools)) {
    if (typeof cmd !== 'string') continue;
    for (const [, , dir, rest] of cmd.matchAll(STACK_PATH))
      assert.ok(
        fs.existsSync(path.join(root, dir + rest)),
        `${name}: ${dir + rest} does not exist`
      );
  }
});
