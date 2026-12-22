// A maintainer skill improves the toolbox itself, so it lives in
// .ai/maintainer and is not shipped: it is in neither the registry, the npm
// package, nor the prompts list (the editor's `/` menu).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root } from '../lib/text-guard.mjs';

const MAINTAINER = ['competitive-analysis'];
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const surfaces = JSON.parse(read('.ai/agent-surfaces.json')).entries;

for (const name of MAINTAINER) {
  test(`${name} is kept in .ai/maintainer`, () => {
    for (const kind of ['skills', 'workflows'])
      assert.ok(
        fs.existsSync(path.join(root, '.ai/maintainer', kind, `${name}.md`)),
        `.ai/maintainer/${kind}/${name}.md is missing`
      );
  });

  // AGENTS.md: every get_skills call supplies all four fields.
  test(`the ${name} launcher asks for all four get_skills fields`, () => {
    const launcher = read(`.ai/maintainer/workflows/${name}.md`);
    for (const field of ['skillName', 'projectName', 'model', 'agent'])
      assert.ok(
        new RegExp(`^ *- ${field}: "`, 'm').test(launcher),
        `the ${name} launcher does not ask for "${field}"`
      );
  });

  test(`${name} is not in the registry`, () => {
    const listed = surfaces.some((e) => [e.name, e.fetchName].includes(name));
    assert.ok(!listed, `registry contains ${name}`);
    const { nodes } = JSON.parse(read('.ai/skills.graph.json'));
    assert.ok(!nodes.some((n) => n.name === name), `graph contains ${name}`);
    assert.ok(
      !read('.ai/cursor-skills.manifest').includes(name),
      `Cursor manifest contains ${name}`
    );
  });

  // The server lists as prompts the entries it can offer an editor
  // (PromptHandlers.eligible in mcp-server/handlers/prompts.ts).
  test(`${name} is not in the prompts list`, () => {
    const prompts = surfaces.filter((e) => e.ideEligible).map((e) => e.name);
    assert.ok(!prompts.includes(name), `prompts list contains ${name}`);
  });

  test(`${name} is not in the npm stage`, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-maintainer-'));
    try {
      const stage = path.join(root, 'scripts/stage-npm-package.mjs');
      const result = spawnSync(process.execPath, [stage, out], {
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      const staged = fs
        .readdirSync(out, { recursive: true })
        .filter((file) => /maintainer/.test(file) || file.includes(name));
      assert.deepEqual(staged, [], `npm stage contains ${staged.join(', ')}`);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
}
