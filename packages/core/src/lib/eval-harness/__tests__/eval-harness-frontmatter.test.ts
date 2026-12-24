/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { parseFrontmatter } from '../../skills/safe-matter';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const read = (rel: string) =>
  fs.readFileSync(path.join(REPO_ROOT, rel), 'utf-8');

/** LR1 (§8A.2): every tier, the small class, listed in the review phase. */
describe('eval-harness skill frontmatter', () => {
  it('targets local, api and subscription, needs only a small model, phase review', () => {
    const { data } = parseFrontmatter(read('.ai/skills/eval-harness.md'));
    expect([...data.targets].sort()).toEqual(['api', 'local', 'subscription']);
    expect(data.minModelClass).toBe('small');
    expect(data.phase).toBe('review');
  });

  it('the generated skill graph carries the same targets and class', () => {
    const graph = JSON.parse(read('.ai/skills.graph.json'));
    const node = graph.nodes.find(
      (n: { name: string }) => n.name === 'eval-harness'
    );
    expect(node?.minModelClass).toBe('small');
    expect([...node.targets].sort()).toEqual(['api', 'local', 'subscription']);
  });
});

/** Stack-agnostic like the sibling skills: discovery first, no stack claim. */
describe('eval-harness skill and launcher text', () => {
  const skill = read('.ai/skills/eval-harness.md');
  const launcher = read('.agents/workflows/eval-harness.md');

  it('claims no single stack and starts with stack discovery', () => {
    for (const text of [skill, launcher]) {
      const { description } = parseFrontmatter(text).data;
      expect(description).not.toMatch(/JS\/TS/);
      expect(description).toMatch(/any codebase[\s\S]*discovers the stack/);
      expect(description).toMatch(
        /TypeScript and JavaScript[\s\S]*SDK rules[\s\S]*provider hosts/
      );
    }
    // The launcher is generated and holds no steps; the skill does.
    expect(skill).toMatch(/`stack:` line/);
    expect(skill).toContain('Tech-Stack Discovery (MANDATORY)');
    expect(skill).toMatch(/`4`\s+no\s+code\s+file/);
  });
});
