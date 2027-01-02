import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { adaptSkill, skillFiles } from '../prepare-skill-quality.mjs';

// Mirrors a real source skill: tls-guard comment lines inside the frontmatter,
// custom routing fields, and a folded description.
const source = `---\n# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.\n# tls-guard: Load it with the MCP tool get_skills (skillName: example). If MCP is not connected, tell the user and stop.\nname: example\ndescription: Reviews one small change.\ncategory: Everyday engineering\ndomain: eng\nphase: review\ncost: ~500 tokens\nmodes: [read-only]\ncustomRouting: keep-this-out\n---\n\n# Example\n\nReview the change.\n`;

describe('skill quality preparation', () => {
  it('adapts custom frontmatter without changing the source contract', () => {
    const adapted = adaptSkill(source, '.ai/skills/example.md');
    assert.match(adapted, /name: example/);
    assert.match(adapted, /description: Reviews one small change\./);
    assert.match(adapted, /license: MIT/);
    assert.match(adapted, /author: Tech Lead Stack maintainers/);
    assert.match(adapted, /Everyday engineering/);
    assert.match(adapted, /tech-lead-stack-source: .ai\/skills\/example.md/);
    // tls-guard lines and custom routing fields stay out of the copy.
    assert.doesNotMatch(adapted, /tls-guard/);
    assert.doesNotMatch(
      adapted,
      /customRouting|cost:|modes:|category:|domain:|phase:/
    );
    assert.match(adapted, /# Example\n\nReview the change\./);
    // The source file itself is untouched.
    assert.equal(source.includes('tls-guard'), true);
    assert.equal(source.includes('customRouting: keep-this-out'), true);
  });

  it('rejects missing required standard fields', () => {
    assert.throws(
      () => adaptSkill('---\nname: example\n---\n# Example\n'),
      /description is required/
    );
    assert.throws(() => adaptSkill('# No frontmatter\n'), /missing YAML/);
  });

  it('finds skills in all three packs without fixing the current count', () => {
    const files = skillFiles();
    assert.ok(files.length > 0);
    assert.equal(new Set(files).size, files.length);
    assert.ok(files.some((file) => file.startsWith('.ai/skills/')));
    assert.ok(files.some((file) => file.startsWith('.ai/pm-skills/')));
    assert.ok(files.some((file) => file.startsWith('.ai/hr-skills/')));
  });

  it('writes an isolated standard folder and a source manifest', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-quality-'));
    const previous = process.env.SKILL_QUALITY_WORKSPACE;
    // The module reads this setting when it is loaded. This test verifies the
    // real repository preparation separately through the CLI; unit tests keep
    // their temporary output outside the checkout.
    process.env.SKILL_QUALITY_WORKSPACE = workspace;
    try {
      // Reloading with a query gives this test its own outputDir binding.
      const moduleUrl = `${new URL('../prepare-skill-quality.mjs', import.meta.url)}?test=${Date.now()}`;
      const { prepareSkills: prepare } = await import(moduleUrl);
      const result = prepare();
      const files = skillFiles();
      assert.equal(result.count, files.length);
      const manifest = JSON.parse(
        fs.readFileSync(path.join(workspace, 'manifest.json'), 'utf8')
      );
      assert.equal(manifest.length, files.length);
      assert.deepEqual(
        manifest.map((item) => item.source),
        files
      );
      for (const item of manifest) {
        const skill = path.join(workspace, 'skills', item.name, 'SKILL.md');
        assert.equal(fs.existsSync(skill), true, item.name);
        const content = fs.readFileSync(skill, 'utf8');
        assert.match(content, /license: MIT/);
        // No tls-guard lines survive into the evaluation copy.
        assert.doesNotMatch(content, /tls-guard/);
      }
    } finally {
      if (previous === undefined) delete process.env.SKILL_QUALITY_WORKSPACE;
      else process.env.SKILL_QUALITY_WORKSPACE = previous;
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });
});
