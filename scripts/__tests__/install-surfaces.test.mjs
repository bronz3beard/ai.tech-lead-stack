import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { tsImport } from 'tsx/esm/api';

import { menuLine } from '../../packages/core/src/install/ide-commands.mjs';
import {
  renderSurface,
  selectSurfaces,
} from '../../packages/core/src/install/surfaces.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const installDir = path.join(repoRoot, 'packages', 'core', 'src', 'install');
const home = path.join(os.tmpdir(), 'tls-surfaces-home');
const render = (surface, signal) =>
  renderSurface({ surface, root: repoRoot, home, signal });

const ALL_PACKS = ['developer', 'design', 'pm', 'hr'];
// The MCP prompts' copy of menuLine (TS, which Jest loads; it cannot import
// this .mjs, so the two copies are compared here).
const { menuLine: tsMenuLine } = await tsImport(
  '../../packages/core/src/lib/skills/menu-line.ts',
  import.meta.url
);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const eligible = (packs) =>
  JSON.parse(
    fs.readFileSync(path.join(repoRoot, '.ai', 'agent-surfaces.json'), 'utf8')
  ).entries.filter((e) => e.ideEligible && packs.includes(e.pack));

describe('renderSurface', () => {
  test('renders one Claude command per eligible skill, under the given home', async () => {
    const files = await render({
      id: 'claude-code-commands',
      server: 'slm-gate',
      packs: ALL_PACKS,
    });
    const names = files.map((f) => path.basename(f.to)).sort();
    assert.deepEqual(
      names,
      eligible(ALL_PACKS)
        .map((e) => `${e.name}.md`)
        .sort()
    );
    const commandsDir = path.join(home, '.claude', 'commands', 'tls');
    assert.ok(files.every((f) => path.dirname(f.to) === commandsDir));
    const ask = files.find((f) => f.to.endsWith('/ask.md'));
    assert.match(ask.content, /mcp__slm-gate__get_skills/);
    // The sources name the server "tls"; under a gateway every such name
    // must become the gateway's, or the command calls a tool that isn't there.
    const unresolved = files.filter((f) =>
      /\b(?:mcp_)?tls_(?:get_skills?|list_skills|verify_mission_alignment)\b/.test(
        f.content
      )
    );
    assert.deepEqual(
      unresolved.map((f) => path.basename(f.to)),
      []
    );
  });

  test('a rendered Claude command holds no HTML comment', async () => {
    const files = await render({
      id: 'claude-code-commands',
      packs: ALL_PACKS,
    });
    const commented = files.filter((f) => f.content.includes('<!--'));
    assert.deepEqual(
      commented.map((f) => path.basename(f.to)),
      []
    );
  });

  test("a Claude command's description is its menu line: <category> · <summary>", async () => {
    assert.equal(
      menuLine({
        category: 'Planning',
        summary: 'A short plan for small jobs',
      }),
      'Planning · A short plan for small jobs'
    );
    const files = await render({
      id: 'claude-code-commands',
      packs: ALL_PACKS,
    });
    for (const e of eligible(ALL_PACKS)) {
      const file = files.find((f) => path.basename(f.to) === `${e.name}.md`);
      const line = e.category ? `${e.category} · ${e.summary}` : e.summary;
      assert.ok(
        line.length <= 80,
        `${e.name}: "${line}" is over 80 characters`
      );
      assert.match(
        file.content,
        new RegExp(`^description: "${escape(line)}"$`, 'm')
      );
    }
  });

  test('menuLine shows the summary alone for a skill with no category', () => {
    assert.equal(menuLine({ category: null, summary: 'x' }), 'x');
    assert.equal(menuLine({ category: undefined, summary: 'x' }), 'x');
  });

  test('the command copy and the prompt copy of menuLine agree', () => {
    const cases = [
      { category: 'Planning', summary: 'A short plan for small jobs' },
      { category: null, summary: 'Sets up the toolbox' },
      { category: undefined, summary: 'Sets up the toolbox' },
      // 80 characters in all: the longest line R-4 allows.
      { category: 'Building with a team of agents', summary: 'x'.repeat(47) },
    ];
    for (const entry of cases) {
      assert.equal(menuLine(entry), tsMenuLine(entry), JSON.stringify(entry));
    }
    assert.equal(menuLine(cases[3]).length, 80);
  });

  test('respects the recorded packs', async () => {
    const commands = async (packs) =>
      (await render({ id: 'claude-code-commands', packs })).map((f) =>
        path.basename(f.to)
      );
    const developer = await commands(['developer']);
    assert.equal(developer.length, eligible(['developer']).length);
    // The design skills live in .ai/skills beside the Developer ones: only
    // their `pack: design` keeps them out.
    assert.ok(
      !developer.includes('ui-spec-generator.md'),
      'claude-code commands for [developer] contain ui-spec-generator'
    );
    assert.deepEqual(
      developer.filter((n) => /^(pm|hr)-/.test(n)),
      []
    );
    const withDesign = await commands(['developer', 'design']);
    assert.ok(withDesign.includes('ui-spec-generator.md'));
    assert.equal(withDesign.length, developer.length + 3);
  });

  test('is deterministic: same input, same bytes', async () => {
    for (const id of [
      'claude-code-commands',
      'cursor-skills',
      'continue-prompts',
    ]) {
      const surface = { id, server: 'slm-gate', packs: ALL_PACKS };
      const [a, b] = [await render(surface), await render(surface)];
      assert.deepEqual(a, b, id);
    }
  });

  test('writes Cursor skills as stubs: one per engineering command, with no skill text', async () => {
    const cursor = await render({
      id: 'cursor-skills',
      packs: ['developer', 'design'],
    });
    const dir = path.join(home, '.cursor', 'skills');
    for (const { to, content } of cursor) {
      const rel = path.join('~/.cursor/skills', path.relative(dir, to));
      // A stub is a launcher: frontmatter, then a dozen lines that load the skill.
      assert.match(`${content}`, /^---\n/, rel);
      assert.match(`${content}`, /with the `get_skills` tool/, rel);
      assert.ok(
        `${content}`.split('\n').length < 30 && !/^#+ /m.test(`${content}`),
        `${rel} contains skill text`
      );
    }
    assert.deepEqual(
      cursor.map((f) => path.relative(dir, f.to)).sort(),
      // The engineering commands: the Developer and Design packs.
      eligible(['developer', 'design'])
        .map((e) => path.join(e.name, 'SKILL.md'))
        .sort()
    );
  });

  test('copies Continue prompts, re-rooted at home, with the menu line as description', async () => {
    // No packs named: the Developer pack only.
    const prompts = await render({ id: 'continue-prompts' });
    assert.equal(
      prompts.length,
      eligible(['developer']).filter((e) => e.workflowPath).length
    );
    const ask = prompts.find((f) => f.to.endsWith('/ask.prompt'));
    const launcher = fs.readFileSync(
      path.join(repoRoot, '.agents', 'workflows', 'ask.md'),
      'utf8'
    );
    const entry = eligible(['developer']).find((e) => e.name === 'ask');
    // Only the frontmatter description changes; the rest is the launcher.
    assert.equal(
      `${ask.content}`,
      launcher.replace(
        /^description: .*$/m,
        `description: "${menuLine(entry)}"`
      )
    );
  });

  test('Cursor skills and Continue prompts describe each command by its menu line', async () => {
    const entries = eligible(ALL_PACKS).filter((e) => e.workflowPath);
    for (const id of ['cursor-skills', 'continue-prompts']) {
      const files = await render({ id, packs: ALL_PACKS });
      for (const e of entries) {
        const file = files.find((f) =>
          id === 'cursor-skills'
            ? f.to.endsWith(`/${e.name}/SKILL.md`)
            : f.to.endsWith(`/${path.basename(e.workflowPath, '.md')}.prompt`)
        );
        assert.ok(file, `${id}: no file for ${e.name}`);
        const head = `${file.content}`.split('\n---\n')[0];
        assert.match(
          head,
          new RegExp(`^description: "${escape(menuLine(e))}"$`, 'm'),
          `${id}: ${e.name}`
        );
        // A folded description leaves none of its lines behind.
        assert.equal(head.match(/^description:/gm).length, 1, e.name);
        assert.doesNotMatch(
          head,
          /^description: .*\n[ \t]/m,
          `${id}: ${e.name}`
        );
      }
    }
  });

  test('Cursor skills and Continue prompts follow the packs', async () => {
    const names = async (id, packs) =>
      (await render({ id, packs })).map((f) =>
        path.relative(home, f.to).split(path.sep).slice(2).join('/')
      );
    const developer = ['developer'];
    const prompts = await names('continue-prompts', developer);
    assert.ok(prompts.includes('ask.prompt'));
    assert.ok(
      !prompts.includes('ui-spec-generator.prompt'),
      '~/.continue/prompts has ui-spec-generator with packs [developer]'
    );
    assert.ok(
      !prompts.includes('pm-story-augmenter.prompt'),
      '~/.continue/prompts has pm-story-augmenter with packs [developer]'
    );
    assert.ok(
      (await names('continue-prompts', ['developer', 'pm'])).includes(
        'pm-story-augmenter.prompt'
      ),
      '~/.continue/prompts lacks pm-story-augmenter with packs [developer, pm]'
    );

    const skills = await names('cursor-skills', developer);
    assert.ok(skills.includes('ask/SKILL.md'));
    assert.deepEqual(
      skills.filter((s) =>
        /ui-spec-generator|style-logic|design-system/.test(s)
      ),
      [],
      '~/.cursor/skills has design skills with packs [developer]'
    );
    assert.equal(
      (await names('cursor-skills', ['developer', 'design'])).length,
      skills.length + eligible(['design']).length
    );
  });

  test('stops when the signal is aborted', async () => {
    await assert.rejects(
      render({ id: 'continue-prompts' }, AbortSignal.abort()),
      { name: 'AbortError' }
    );
  });

  test('rejects an unknown surface', async () => {
    await assert.rejects(render({ id: 'nope' }), /unknown surface: nope/);
  });
});

describe('selectSurfaces', () => {
  const claude = {
    id: 'claude-code-commands',
    server: 'slm-gate',
    packs: ['developer', 'pm'],
    // Written by a version from before packs; dropped when carried over.
    domains: ['eng', 'pm', 'hr'],
    files: ['/x/ask.md'],
  };

  test('keeps a recorded surface whose editor this run did not look at', () => {
    // `init --ide cursor` evaluates Cursor only: the Claude commands stay.
    const selected = selectSurfaces({
      chosen: [{ id: 'cursor-skills' }],
      recorded: [claude],
      evaluatedEditors: ['cursor'],
    });
    assert.deepEqual(selected, [
      { id: 'cursor-skills' },
      {
        id: 'claude-code-commands',
        server: 'slm-gate',
        packs: ['developer', 'pm'],
      },
    ]);
  });

  test('drops a recorded surface whose editor was evaluated and not chosen', () => {
    const selected = selectSurfaces({
      chosen: [],
      recorded: [claude],
      evaluatedEditors: ['claude-code'],
    });
    assert.deepEqual(selected, []);
  });

  test('this run’s choice replaces the recorded options', () => {
    const selected = selectSurfaces({
      chosen: [{ id: 'claude-code-commands', server: 'tech-lead-stack' }],
      recorded: [claude],
      evaluatedEditors: [],
    });
    assert.deepEqual(selected, [
      { id: 'claude-code-commands', server: 'tech-lead-stack' },
    ]);
  });
});

describe('the refresh path never blocks the event loop', () => {
  // Everything the MCP server runs at start lives in these files; a *Sync call
  // in any of them would stall the server while it answers requests.
  const files = [
    'ide-commands.mjs',
    'surfaces.mjs',
    'reconcile.mjs',
    'refresh.mjs',
    'guard-home.mjs',
    'lock.mjs',
    'version.mjs',
  ];
  for (const file of files) {
    test(`${file} uses no synchronous fs call`, (t) => {
      const full = path.join(installDir, file);
      if (!fs.existsSync(full)) return t.skip('not written yet');
      assert.doesNotMatch(fs.readFileSync(full, 'utf8'), /\b\w+Sync\(/);
    });
  }
});
