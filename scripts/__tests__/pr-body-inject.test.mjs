import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, execSync } from 'child_process';
import { fileURLToPath } from 'url';

describe('pr-body-inject and resolve-labels', () => {
  it('pr-body-inject should be executable', () => {
    assert.doesNotThrow(() => {
      execSync('node --check scripts/pr-body-inject.mjs');
    });
  });

  // In a linked project `.ai` is a link into the one toolbox clone, which
  // every linked project shares: the body (and its audit) stays in the project.
  it('pr-body-inject writes the body under .tls/output, never through .ai', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-body-'));
    const clone = path.join(tmp, 'clone/.ai');
    const project = path.join(tmp, 'project');
    fs.mkdirSync(clone, { recursive: true });
    fs.mkdirSync(project);
    fs.symlinkSync(clone, path.join(project, '.ai'));
    fs.writeFileSync(path.join(project, 'template.md'), '# PR\n');
    const script = fileURLToPath(
      new URL('../pr-body-inject.mjs', import.meta.url)
    );
    const out = execFileSync(process.execPath, [script, 'template.md'], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const outPath = '.tls/output/pr-automator/pr-body.md';
    assert.strictEqual(JSON.parse(out).outPath, outPath);
    assert.ok(
      fs.readFileSync(path.join(project, outPath), 'utf8').startsWith('# PR')
    );
    assert.strictEqual(
      fs.readFileSync(path.join(project, '.tls/.gitignore'), 'utf8'),
      '*\n'
    );
    assert.deepStrictEqual(fs.readdirSync(clone), []);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('pr-body-inject keeps `$` signs of the review as they are', () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-body-'));
    const review = '.tls/output/code-review/pre-commit-review.md';
    fs.mkdirSync(path.join(project, path.dirname(review)), { recursive: true });
    const text = "Use $& and $$ and $' in the pattern";
    fs.writeFileSync(path.join(project, review), text);
    fs.writeFileSync(
      path.join(project, 'template.md'),
      '- [ ] {{code-review-checklist-evidence}}\n<!-- pr-automator:audit:start -->old<!-- pr-automator:audit:end -->\n'
    );
    const script = fileURLToPath(
      new URL('../pr-body-inject.mjs', import.meta.url)
    );
    const out = execFileSync(process.execPath, [script, 'template.md'], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const { outPath } = JSON.parse(out);
    const body = fs.readFileSync(path.join(project, outPath), 'utf8');
    assert.ok(body.includes(text), body);
    fs.rmSync(project, { recursive: true, force: true });
  });

  it('resolve-labels should be executable', () => {
    assert.doesNotThrow(() => {
      execSync('node --check scripts/resolve-labels.mjs');
    });
  });

  it('classifyDiff (resolve-labels) behaves deterministically', async () => {
    const { classifyDiff } = await import('../resolve-labels.mjs');
    const result = classifyDiff({
      files: ['src/components/Button.tsx', 'package.json'],
      commitSubjects: ['feat: add shiny button', 'fix: dependency issue'],
      hasUiChange: true
    });

    assert.ok(result.includes('enhancement'));
    assert.ok(result.includes('bug'));
    assert.ok(result.includes('ui'));
    assert.ok(!result.includes('nouiimpact'));
    // The previous test failed on 'dependencies' because our classifyDiff only adds it if there are NO OTHER files.
    // In this array, 'src/components/Button.tsx' is "other".
    const depResult = classifyDiff({
      files: ['package.json'],
      commitSubjects: [],
      hasUiChange: false
    });
    assert.ok(depResult.includes('dependencies'));
    assert.ok(depResult.includes('nouiimpact'));
  });
});
